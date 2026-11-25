import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createTestDatabase } from "../../fixtures/database";
import { launch, repoRoot } from "../../fixtures/process";

// Run inside the Auth workspace to exercise Auth and its Email and DB dependencies.
const exerciseJobs = String.raw`
import assert from "node:assert/strict";
import { join } from "node:path";
import { createAuth } from "@kipivo/auth/factory";
import { createDatabase } from "@kipivo/db/factory";
import { runMigrations } from "@kipivo/db/migrate";
import { configApp } from "@kipivo/db/schema";
import { createEmailConfig } from "@kipivo/email/config";
import { createEmailQueue } from "@kipivo/email/factory";

const databaseUrl = process.env.DATABASE_URL;
await runMigrations(databaseUrl, join(process.cwd(), "../../packages/db/drizzle"));
const producer = createDatabase(databaseUrl);
const replica = createDatabase(databaseUrl);
const sql = producer.db.$client;
const jobs = producer.repositories.jobs;
const secret = "durable-auth-mail-isolated-integration-secret";
const settings = { apiKey: "test-provider-key", from: "sender@example.test" };
const queueFor = (jobs) => createEmailQueue({ jobs, secret, load: async () => settings });
const queue = queueFor(jobs);
const recipient = "owner@example.test";
const subject = "Sign-in mail";
const messages = [];
globalThis.fetch = async (url, request) => {
  assert.equal(url, "https://api.resend.com/emails");
  messages.push({ key: new Headers(request.headers).get("Idempotency-Key"), body: request.body });
  return new Response(null, { status: 202 });
};
const deadline = () => new Date(Date.now() + 60_000);
const signal = new AbortController().signal;
const deliver = (text) => queue.enqueue({ to: recipient, subject, text }, deadline());

try {
  await deliver("private OTP 987654");
  const [pending] = await sql.unsafe("select id, payload from auth_email_job");
  assert(!pending.payload.includes("987654"));
  assert(!pending.payload.includes(recipient));

  // Two independent connections compete for the same committed job.
  await Promise.all([queue.drain(signal), queueFor(replica.repositories.jobs).drain(signal)]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].key, "auth-email/" + pending.id);
  const [sent] = await sql.unsafe("select status, payload from auth_email_job where id = $1", [pending.id]);
  assert.deepEqual({ status: sent.status, payload: sent.payload }, { status: "sent", payload: null });

  // Lose the supplier's successful result before recording it. A new worker can retry
  // only after the abandoned lease expires, with the same idempotency key and payload.
  await deliver("private one-time link");
  let abandoned;
  const crashing = queueFor({ ...jobs, settleEmail: async (lease) => {
    abandoned = lease;
    throw new Error("Simulated process loss");
  }});
  await assert.rejects(crashing.drain(signal), /settle an authentication email job/);
  assert.equal(messages.length, 2);
  const restarted = queueFor(replica.repositories.jobs);
  await restarted.drain(signal);
  assert.equal(messages.length, 2);
  await sql.unsafe("update auth_email_job set lease_until = now() - interval '1 second' where id = $1", [abandoned.id]);
  await restarted.drain(signal);
  assert.equal(messages.length, 3);
  assert.deepEqual(messages[2], messages[1]);
  assert.equal(await jobs.settleEmail(abandoned, { status: "failed", failure: "provider" }), false);
  const [recovered] = await sql.unsafe("select status, attempts, payload, lease_token from auth_email_job where id = $1", [abandoned.id]);
  assert.equal(recovered.status, "sent");
  assert.equal(recovered.attempts, 2);
  assert.equal(recovered.payload, null);
  assert.equal(recovered.lease_token, null);

  await deliver("expired credentials");
  await sql.unsafe("update auth_email_job set expires_at = now() - interval '1 second', created_at = now() - interval '60 seconds' where status = 'pending'");
  assert(await jobs.oldestPendingEmailSeconds() >= 60);
  await sql.unsafe("update auth_email_job set finished_at = now() - interval '8 days' where id = $1", [pending.id]);
  const outcomes = [];
  await queueFor(replica.repositories.jobs).drain(signal, outcome => outcomes.push(outcome));
  assert.deepEqual(outcomes, ["expired"]);
  assert.equal(messages.length, 3);
  assert.equal(await jobs.oldestPendingEmailSeconds(), 0);
  assert.equal((await sql.unsafe("select id from auth_email_job where id = $1", [pending.id])).length, 0);
  const [expired] = await sql.unsafe("select status, payload, failure from auth_email_job where failure = 'expired'");
  assert.deepEqual({ status: expired.status, payload: expired.payload }, { status: "failed", payload: null });

  // Better Auth's reset callback must propagate an enqueue failure instead of returning success.
  let enabled = false;
  let rejectEnqueue;
  let startEnqueue;
  const enqueueStarted = new Promise(resolve => { startEnqueue = resolve; });
  const enqueueResult = new Promise((_resolve, reject) => { rejectEnqueue = reject; });
  const origin = "http://127.0.0.1:31991";
  const auth = createAuth({
    baseURL: origin, secret, database: producer.db,
    isSetupOpen: async () => false,
    emailEnabled: async () => enabled,
    enqueue: () => { startEnqueue(); return enqueueResult; },
    isLastAdmin: async () => false,
    deleteAccount: async () => "not_found",
  });
  const request = (path, data) => auth.handler(new Request(origin + "/api/auth" + path, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(data),
  }));
  const registered = await request("/sign-up/email", { name: "Board owner", email: recipient, password: "test-owner-password" });
  assert.equal(registered.status, 200);
  enabled = true;
  let responded = false;
  const reset = request("/request-password-reset", { email: recipient }).then(response => { responded = true; return response; });
  await enqueueStarted;
  assert.equal(responded, false);
  rejectEnqueue(new Error("private database failure"));
  const result = await reset;
  assert.equal(result.status, 503);
  assert(!(await result.text()).includes("private database failure"));

  // A standalone Auth process should drain jobs already stored when it starts.
  const saved = createEmailConfig(secret).update(
    { enabled: false, from: null, sealedKey: null },
    { enabled: true, ...settings },
  );
  await producer.db.insert(configApp).values({ key: "email_delivery", value: saved });
  await deliver("persisted before standalone auth started");
  const [backlog] = await sql.unsafe("select id from auth_email_job where status = 'pending'");
  process.env.AUTH_URL = origin;
  process.env.AUTH_SECRET = secret;
  const { database: standaloneDatabase } = await import("@kipivo/db");
  const { auth: standalone, closeAuth } = await import("@kipivo/auth");
  try {
    assert(standalone);
    for (let attempt = 0; attempt < 50; attempt++) {
      const [job] = await sql.unsafe("select status from auth_email_job where id = $1", [backlog.id]);
      if (job.status === "sent") break;
      await Bun.sleep(100);
    }
    const [job] = await sql.unsafe("select status, payload from auth_email_job where id = $1", [backlog.id]);
    assert.deepEqual({ status: job.status, payload: job.payload }, { status: "sent", payload: null });
    assert.equal(messages[3].key, "auth-email/" + backlog.id);
  } finally {
    await closeAuth();
    await standaloneDatabase.close();
  }
} finally {
  await Promise.all([producer.close(), replica.close()]);
}
`;

test("auth mail uses the same provider key and body after lease recovery", async () => {
  const database = await createTestDatabase();
  const probe = launch(["--no-env-file", "-e", exerciseJobs], join(repoRoot, "packages/auth"), {
    DATABASE_URL: database.url,
  });
  try {
    const { code, output } = await probe.waitForExit();
    expect(code, output).toBe(0);
  } finally {
    await probe.stop();
    await database.drop();
  }
});
