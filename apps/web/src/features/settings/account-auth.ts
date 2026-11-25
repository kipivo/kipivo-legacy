import { z } from "zod";
import { authRequest } from "@/features/account/auth-client";

const linkedAccounts = z.array(z.object({ providerId: z.string(), userId: z.string() }));
const loginSessions = z.array(
  z.object({
    id: z.string(),
    userAgent: z.string().nullish(),
    expiresAt: z.iso.datetime({ offset: true }),
  }),
);

export type LoginSession = z.infer<typeof loginSessions>[number];

export async function readSignInMethods(accountId: string, signal: AbortSignal) {
  const response = await authRequest("/list-accounts", { signal });
  const accounts = linkedAccounts.parse(await response.json());
  if (accounts.some((account) => account.userId !== accountId)) {
    throw new Error("Account changed while loading sign-in methods.");
  }
  return [...new Set(accounts.map((account) => account.providerId))];
}

export async function readLoginSessions(sessionId: string, signal: AbortSignal) {
  const response = await authRequest("/devices", { signal });
  const sessions = loginSessions.parse(await response.json());
  if (!sessions.some((session) => session.id === sessionId)) {
    throw new Error("Session changed while loading devices.");
  }
  return sessions;
}
