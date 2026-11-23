import { installationRequired } from "@kipivo/auth/errors";

export const emailAlreadyRegistered = "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL";

const errorCodes: Partial<Record<number, string>> = {
  400: "MISSING_RESPONSE",
  403: "VERIFICATION_FAILED",
  409: installationRequired,
  422: emailAlreadyRegistered,
};

class AuthRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Authentication request failed (${status}).`);
  }
}

export function authErrorStatus(error: unknown) {
  return error instanceof AuthRequestError ? error.status : undefined;
}

export function authErrorCode(error: unknown) {
  return error instanceof AuthRequestError ? error.code : undefined;
}

export async function authRequest(
  path: `/${string}`,
  {
    body,
    signal,
    captchaToken,
  }: { body?: object; signal?: AbortSignal; captchaToken?: string } = {},
) {
  const headers = new Headers();
  if (body) headers.set("Content-Type", "application/json");
  if (captchaToken) headers.set("X-Captcha-Response", captchaToken);
  const response = await fetch(`/api/auth${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (response.ok) return response;
  const code = errorCodes[response.status];
  if (code) {
    const details: unknown = await response.json().catch(() => undefined);
    if (details && typeof details === "object" && "code" in details && details.code === code) {
      throw new AuthRequestError(response.status, code);
    }
  }
  throw new AuthRequestError(response.status);
}
