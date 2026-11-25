import { z } from "zod";

export const emailMessage = z.strictObject({
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  html: z.string().optional(),
});

export type EmailMessage = z.infer<typeof emailMessage>;
export type EmailSettings = { apiKey: string; from: string };

export type EmailDeliveryResult =
  | { status: "sent" }
  | { status: "failed" }
  | { status: "retry"; afterMs?: number };

function retryAfter(value: string | null) {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

export async function sendEmail(
  message: EmailMessage & { from: string },
  apiKey: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<EmailDeliveryResult> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(message),
    redirect: "error",
    signal,
  });
  if (response.ok) return { status: "sent" };
  if (response.status === 409) {
    const error = await response.json().catch(() => null);
    if (
      !error ||
      typeof error !== "object" ||
      !("name" in error) ||
      error.name !== "concurrent_idempotent_requests"
    )
      return { status: "failed" };
  } else if (![408, 429].includes(response.status) && response.status < 500) {
    return { status: "failed" };
  }
  return { status: "retry", afterMs: retryAfter(response.headers.get("Retry-After")) };
}
