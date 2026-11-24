import type { NativeAuthorization } from "@kipivo/auth/native";
import { m } from "@kipivo/i18n/messages";
import { Link } from "@tanstack/react-router";
import { requireInstallation } from "./install-status";

const authDestinations = [
  "/admin",
  "/admin/accounts",
  "/admin/audit",
  "/admin/config",
  "/device",
  "/files",
  "/settings",
  "/workbench",
] as const;
type AuthDestination = (typeof authDestinations)[number];
export type AuthSearch = {
  next?: AuthDestination;
  user_code?: string;
  authorize?: NativeAuthorization;
};
type AuthQuery = Omit<AuthSearch, "authorize"> & { authorize?: unknown };

export function authSearch({ next, user_code, authorize }: Record<string, unknown>): AuthQuery {
  const destination = authDestinations.find((path) => path === next);
  const code = typeof user_code === "string" && user_code.trim() ? user_code.trim() : undefined;
  return { next: destination, ...(code ? { user_code: code } : {}), authorize };
}

export async function loadAuthSearch({ search }: { search: AuthQuery }): Promise<{
  authSearch: AuthSearch;
}> {
  await requireInstallation();
  const { next, user_code, authorize } = search;
  // validateSearch is synchronous. Parse device requests when the auth route loads.
  if (authorize !== undefined) {
    const { nativeAuthorization } = await import("@kipivo/auth/native");
    const request = nativeAuthorization.safeParse(authorize);
    if (request.success) return { authSearch: { authorize: request.data } };
  }
  return {
    authSearch: next ? { next, ...(next === "/device" && user_code ? { user_code } : {}) } : {},
  };
}

type SocialCallbackError =
  | "access_denied"
  | "account_not_linked"
  | "email_not_found"
  | "social_sign_in_failed";

export function socialAuthSearch(
  input: Record<string, unknown>,
): AuthQuery & { error?: SocialCallbackError } {
  const { error } = input;
  const search = authSearch(input);
  switch (error) {
    case "access_denied":
    case "account_not_linked":
    case "email_not_found":
      return { ...search, error };
    default:
      return typeof error === "string" && error
        ? { ...search, error: "social_sign_in_failed" }
        : search;
  }
}

export function afterSignIn({ next, user_code, authorize }: AuthSearch) {
  if (authorize) return { to: "/authorize" as const, search: authorize };
  if (next === "/device") return { to: "/device" as const, search: user_code ? { user_code } : {} };
  return { to: next ?? ("/" as const) };
}

export function SignInLink({
  label = m.authBackToSignIn({}, { locale: "en" }),
  ...search
}: AuthSearch & { label?: string }) {
  return (
    <Link
      to="/sign-in"
      search={search}
      className="mt-5 inline-block text-sm underline underline-offset-4"
    >
      {label}
    </Link>
  );
}
