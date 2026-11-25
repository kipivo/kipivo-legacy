import { afterEach, expect, it, vi } from "vitest";
import { createEmailQueue, type EmailJobRepository } from "./factory";

const message = {
  to: "person@example.com",
  subject: "Sign in",
  text: "Private verification code: 987654",
  html: "<p>Private verification code: 987654</p>",
};
const settings = { apiKey: "test-key", from: "sender@example.com" };
const emptyRepository = {
  enqueueEmail: async () => {},
  claimEmail: async () => [],
  settleEmail: async () => true,
  purgeEmail: async () => [],
} satisfies EmailJobRepository;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("acknowledges enqueue only after storing an encrypted message with the credential deadline", async () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  const notify = vi.fn();
  const enqueue = vi.fn<EmailJobRepository["enqueueEmail"]>(() => promise);
  const queue = createEmailQueue({
    jobs: { ...emptyRepository, enqueueEmail: enqueue },
    secret: "unit-test-secret",
    load: async () => settings,
    notify,
  });
  const expiresAt = new Date(Date.now() + 60_000);
  const accepted = queue.enqueue(message, expiresAt);
  await vi.waitFor(() => expect(enqueue).toHaveBeenCalledOnce());
  const [[stored]] = enqueue.mock.calls;
  expect(stored.expiresAt).toEqual(expiresAt);
  expect(stored.payload).not.toContain(message.to);
  expect(stored.payload).not.toContain("987654");
  expect(notify).not.toHaveBeenCalled();
  resolve();
  await accepted;
  expect(notify).toHaveBeenCalledOnce();
});

it("keeps the provider key and payload stable while using current credentials for a retry", async () => {
  type Pending = Parameters<EmailJobRepository["enqueueEmail"]>[0];
  const jobs: Pending[] = [];
  const dates = new Date("2026-11-25T00:00:00Z");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(dates);
  let attempts = 0;
  const settled = vi.fn<EmailJobRepository["settleEmail"]>(async () => true);
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    attempts === 1
      ? new Response(null, { status: 429, headers: { "Retry-After": "12" } })
      : new Response(null, { status: 202 }),
  );
  vi.stubGlobal("fetch", fetch);
  let activeSettings = settings;
  const queue = createEmailQueue({
    jobs: {
      ...emptyRepository,
      enqueueEmail: async (job) => {
        jobs.push(job);
      },
      claimEmail: async () => {
        attempts++;
        return [{ ...jobs[0]!, attempts, leaseToken: `lease-${attempts}` }];
      },
      settleEmail: settled,
    },
    secret: "unit-test-secret",
    load: async () => activeSettings,
  });
  const status = vi.fn();
  const signal = new AbortController().signal;
  await queue.enqueue(message, new Date(Date.now() + 60_000));
  await queue.drain(signal, status);
  expect(settled.mock.calls[0]?.[1]).toEqual({
    status: "retry",
    availableAt: new Date(Date.now() + 12_000),
  });

  vi.setSystemTime(new Date(Date.now() + 12_000));
  activeSettings = { apiKey: "rotated-key", from: "new-sender@example.com" };
  await queue.drain(signal, status);
  const [first, retry] = fetch.mock.calls.map(([, init]) => init!);
  const headers = new Headers(retry?.headers);
  expect(headers.get("Idempotency-Key")).toBe(new Headers(first?.headers).get("Idempotency-Key"));
  expect(headers.get("Idempotency-Key")).toBe(`auth-email/${jobs[0]?.id}`);
  expect(headers.get("Authorization")).toBe("Bearer rotated-key");
  expect(retry?.body).toBe(first?.body);
  expect(JSON.parse(String(retry?.body))).toEqual({ ...message, from: settings.from });
  expect(status.mock.calls).toEqual([["retry"], ["sent"]]);
});
