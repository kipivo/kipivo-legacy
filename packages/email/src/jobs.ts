import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createEmailCipher } from "./config";
import {
  emailMessage,
  sendEmail,
  type EmailDeliveryResult,
  type EmailMessage,
  type EmailSettings,
} from "./sender";

export type EmailJobOutcome = "sent" | "failed" | "retry" | "expired";
type Failure = "expired" | "attempts" | "provider" | "disabled" | "payload";
interface Lease {
  id: string;
  leaseToken: string;
}
interface ClaimedEmail extends Lease {
  payload: string;
  expiresAt: Date;
  attempts: number;
}
type Settlement =
  | { status: "sent" }
  | { status: "failed"; failure: Failure }
  | { status: "retry"; availableAt: Date };

export interface EmailJobRepository {
  enqueueEmail(job: { id: string; payload: string; expiresAt: Date }): Promise<void>;
  claimEmail(options: {
    leaseMs: number;
    maxAttempts: number;
    limit: number;
  }): Promise<ClaimedEmail[]>;
  settleEmail(lease: Lease, settlement: Settlement): Promise<boolean>;
  purgeEmail(options: {
    maxAttempts: number;
    retentionMs: number;
  }): Promise<("attempts" | "expired")[]>;
}

const maxAgeMs = 15 * 60_000;
const maxAttempts = 5;
const leaseMs = 45_000;
const timeoutMs = 10_000;
const retentionMs = 7 * 24 * 60 * 60_000;
const cleanupIntervalMs = 60_000;
const batchSize = 3;
const maxBatches = 4;

export function createEmailQueue({
  jobs,
  secret,
  load,
  notify,
}: {
  jobs: EmailJobRepository;
  secret: string;
  load: () => Promise<EmailSettings | null>;
  notify?: () => void;
}) {
  const cipher = createEmailCipher(secret, "email/job/payload/v1");
  const envelope = emailMessage.extend({ from: z.email() });
  let nextCleanup = 0;

  async function deliver(job: ClaimedEmail): Promise<Settlement> {
    if (Date.now() >= job.expiresAt.getTime()) return { status: "failed", failure: "expired" };
    let message: z.infer<typeof envelope>;
    try {
      message = envelope.parse(JSON.parse(cipher.open(job.payload, job.id)));
    } catch {
      return { status: "failed", failure: "payload" };
    }

    let result: EmailDeliveryResult;
    try {
      const settings = await load();
      if (!settings) return { status: "failed", failure: "disabled" };
      const remaining = job.expiresAt.getTime() - Date.now();
      if (remaining <= 0) return { status: "failed", failure: "expired" };
      result = await sendEmail(
        message,
        settings.apiKey,
        `auth-email/${job.id}`,
        AbortSignal.timeout(Math.min(remaining, timeoutMs)),
      );
    } catch {
      result = { status: "retry" };
    }
    if (result.status === "sent") return { status: "sent" };
    if (result.status === "failed") return { status: "failed", failure: "provider" };
    if (job.attempts >= maxAttempts) return { status: "failed", failure: "attempts" };
    const backoff = 5_000 * 2 ** (job.attempts - 1);
    const next = Date.now() + Math.max(backoff, result.afterMs ?? 0);
    if (next >= job.expiresAt.getTime()) return { status: "failed", failure: "expired" };
    return { status: "retry", availableAt: new Date(next) };
  }

  return {
    async enqueue(message: EmailMessage, credentialExpiresAt: Date) {
      const settings = await load();
      if (!settings) throw new Error("Email delivery is disabled.");
      const now = Date.now();
      const expiresAt = new Date(Math.min(credentialExpiresAt.getTime(), now + maxAgeMs));
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now)
        throw new Error("Authentication email has already expired.");
      const id = randomUUID();
      // Keep the provider payload identical on retries even if the configured sender changes.
      const payload = cipher.seal(JSON.stringify({ ...message, from: settings.from }), id);
      await jobs.enqueueEmail({ id, payload, expiresAt });
      try {
        notify?.();
      } catch {
        // The job is already durable and polling can recover a lost wake-up.
      }
    },

    async drain(signal: AbortSignal, onResult?: (result: EmailJobOutcome) => void) {
      for (let i = 0; i < maxBatches && !signal.aborted; i++) {
        const batch = await jobs.claimEmail({ leaseMs, maxAttempts, limit: batchSize });
        if (!batch.length) break;
        // Let the current batch finish even on shutdown; stop claiming new work.
        const outcomes = await Promise.allSettled(
          batch.map(async (job) => {
            const result = await deliver(job);
            if (await jobs.settleEmail(job, result)) {
              onResult?.(
                result.status === "failed" && result.failure === "expired"
                  ? "expired"
                  : result.status,
              );
            }
          }),
        );
        if (outcomes.some((outcome) => outcome.status === "rejected"))
          throw new Error("Could not settle an authentication email job.");
        if (batch.length < batchSize) break;
      }
      if (!signal.aborted && Date.now() >= nextCleanup) {
        for (const failure of await jobs.purgeEmail({ maxAttempts, retentionMs })) {
          onResult?.(failure === "expired" ? "expired" : "failed");
        }
        nextCleanup = Date.now() + cleanupIntervalMs;
      }
    },
  };
}
