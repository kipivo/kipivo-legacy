import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import {
  oauthDeviceAuthorization,
  oauthProvider,
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { passkey } from "@better-auth/passkey";
import type { Database } from "@kipivo/db/factory";
import * as schema from "@kipivo/db/schema";
import type { EmailMessage } from "@kipivo/email/factory";
import { orgAccess } from "@kipivo/rbac/org";
import {
  changeEmailVerification,
  deleteAccountVerification,
  organizationInvitationEmail,
  passwordResetEmail,
  signInCodeEmail,
  signInLinkEmail,
  verifyEmail,
} from "@kipivo/email/templates";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { captcha } from "better-auth/plugins/captcha";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { magicLink } from "better-auth/plugins/magic-link";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import { decodeJwt } from "jose";
import { cliBearerSession } from "./cli-bearer";
import { accountDevices } from "./devices";
import { sessionCookiePrefix, validateAuthSecret, type AuthSettings } from "./env";
import { installationRequired } from "./errors";
import { nativeLogin } from "./native/plugin";
import { githubAuthorization } from "./oauth/github/plugin";
import { mcpScopes, oauthIdentityScopes, oauthScopes } from "./oauth/scopes";

const registrationAction = "sign_up";
const cliDeviceClientId = "kipivo-cli";
const signInMailSeconds = 300;
const resetPasswordSeconds = 3600;
const deleteAccountSeconds = 86400;
const mcpDataScopes = new Set<string>(Object.values(mcpScopes));
const mailPaths = new Set([
  "/sign-in/magic-link",
  "/magic-link/verify",
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
  "/request-password-reset",
  "/reset-password",
  "/send-verification-email",
  "/change-email",
  "/delete-user",
]);

export interface AuthRateLimitStorage {
  consume(
    key: string,
    rule: { window: number; max: number },
  ): Promise<{ allowed: boolean; retryAfter: number | null }>;
}

export interface AuthSecondaryStorage {
  get(key: string): Promise<string | null>;
  getAndDelete(key: string): Promise<string | null>;
  increment(key: string, ttl: number): Promise<number>;
  set(key: string, value: string, ttl?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

type DeleteAccountOutcome = "deleted" | "not_found" | "last_admin";

function opaqueTokenExpiry(seconds: number) {
  // The callbacks run after token creation. Leave headroom for the credential write.
  return new Date(Date.now() + (seconds - 15) * 1000);
}

function verificationExpiry(token: string) {
  return new Date((decodeJwt(token).exp ?? NaN) * 1000);
}

export function createAuth(
  options: Omit<AuthSettings, "socialProviders" | "trustedOrigins"> & {
    database: Database;
    isSetupOpen(): Promise<boolean | undefined>;
    emailEnabled(): Promise<boolean>;
    enqueue(message: EmailMessage, expiresAt: Date): Promise<void>;
    isLastAdmin(userId: string): Promise<boolean>;
    deleteAccount(userId: string): Promise<DeleteAccountOutcome>;
    afterDeleteUser?(userId: string): Promise<void>;
    rateLimitStorage?: AuthRateLimitStorage;
    secondaryStorage?: AuthSecondaryStorage;
    socialProviders?: AuthSettings["socialProviders"];
    trustedOrigins?: AuthSettings["trustedOrigins"];
  },
) {
  validateAuthSecret(options.secret);
  const trustedOrigins = options.trustedOrigins ?? [new URL(options.baseURL).origin];
  const { turnstile } = options;
  const github = options.socialProviders?.github;
  function submitMail(
    to: string,
    content: Omit<EmailMessage, "to">,
    expiresAt: Date,
    availability?: "if-enabled",
  ) {
    const submitted = (async () => {
      if (availability === "if-enabled" && !(await options.emailEnabled())) return;
      await options.enqueue({ to, ...content }, expiresAt);
    })().catch(() => {
      throw new APIError("SERVICE_UNAVAILABLE", {
        message: "Could not queue the email. Try again.",
      });
    });
    pendingMail.add(submitted);
    return submitted;
  }
  const pendingMail = new WeakSet<Promise<unknown>>();
  return betterAuth({
    appName: "Kipivo",
    baseURL: options.baseURL,
    basePath: "/api/auth",
    secret: options.secret,
    trustedOrigins,
    socialProviders: options.socialProviders,
    account: {
      encryptOAuthTokens: true,
      accountLinking: { requireLocalEmailVerified: true },
    },
    onAPIError: { errorURL: new URL("/sign-in", options.baseURL).href },
    verification: {
      storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } },
    },
    database: drizzleAdapter(options.database, { provider: "pg", schema, transaction: true }),
    plugins: [
      nativeLogin(trustedOrigins),
      accountDevices(options.database, trustedOrigins),
      githubAuthorization(
        options.database,
        github && options.githubWebhookSecret
          ? { ...github, secret: options.githubWebhookSecret }
          : undefined,
      ),
      ...(turnstile
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: turnstile.secretKey,
              endpoints: ["/sign-up/email"],
              expectedAction: registrationAction,
              allowedHostnames: trustedOrigins.map((origin) => new URL(origin).hostname),
            }),
          ]
        : []),
      {
        id: "kipivo-auth-methods",
        init(context) {
          const runInBackgroundOrAwait = context.runInBackgroundOrAwait;
          // Better Auth awaits background callbacks by default but logs and swallows failures.
          // Return a failure to callers only for mail that could not be queued.
          return {
            context: {
              async runInBackgroundOrAwait(promise) {
                if (promise instanceof Promise && pendingMail.has(promise)) await promise;
                else await runInBackgroundOrAwait(promise);
              },
            },
          };
        },
        endpoints: {
          emailMethods: createAuthEndpoint("/email-methods", { method: "GET" }, async (ctx) =>
            ctx.json({ enabled: await options.emailEnabled() }),
          ),
          socialMethods: createAuthEndpoint("/social-methods", { method: "GET" }, async (ctx) =>
            ctx.json({ providers: Object.keys(options.socialProviders ?? {}) }),
          ),
          registrationMethods: createAuthEndpoint(
            "/registration-methods",
            { method: "GET" },
            async (ctx) =>
              ctx.json({
                turnstile: turnstile
                  ? { siteKey: turnstile.siteKey, action: registrationAction }
                  : null,
              }),
          ),
        },
      },

      magicLink({
        disableSignUp: true,
        storeToken: "hashed",
        expiresIn: signInMailSeconds,
        sendMagicLink: ({ email, url }) =>
          submitMail(email, signInLinkEmail({ url }), opaqueTokenExpiry(signInMailSeconds)),
      }),
      emailOTP({
        disableSignUp: true,
        storeOTP: "hashed",
        allowedAttempts: 3,
        expiresIn: signInMailSeconds,
        sendVerificationOTP: ({ email, otp }) =>
          submitMail(email, signInCodeEmail({ code: otp }), opaqueTokenExpiry(signInMailSeconds)),
      }),
      twoFactor({
        issuer: "Kipivo",
      }),
      passkey({
        rpName: "Kipivo",
        rpID: options.cookieDomain ?? new URL(options.baseURL).hostname,
        origin: trustedOrigins,
      }),
      jwt(),
      oauthProvider({
        loginPage: "/sign-in",
        consentPage: "/oauth/consent",
        signup: { page: "/sign-up" },
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: false,
        scopes: [...oauthScopes],
        clientRegistrationDefaultScopes: [...oauthIdentityScopes],
        clientRegistrationAllowedScopes: Object.values(mcpScopes),
        validAudiences: [options.baseURL],
        resources: [options.baseURL],
        // Kipivo exposes a single resource. The client allowlist and user consent govern its scopes.
        enforcePerClientResources: false,
      }),
      oauthDeviceAuthorization({
        verificationUri: "/device",
        validateClient: (clientId) => clientId === cliDeviceClientId,
      }),
      organization({
        ...orgAccess,
        sendInvitationEmail: (data) =>
          submitMail(
            data.email,
            organizationInvitationEmail({
              organizationName: data.organization.name,
              inviterName: data.inviter.user.name || data.inviter.user.email,
              role: data.role,
              url: `${options.baseURL}/invitations/${encodeURIComponent(data.id)}`,
            }),
            data.invitation.expiresAt,
            "if-enabled",
          ),
      }),
      cliBearerSession(),
    ],
    disabledPaths: [
      "/email-otp/check-verification-otp",
      "/email-otp/verify-email",
      "/email-otp/request-password-reset",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
      "/email-otp/request-email-change",
      "/email-otp/change-email",
      "/two-factor/send-otp",
      "/two-factor/verify-otp",
    ],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: resetPasswordSeconds,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) =>
        submitMail(
          user.email,
          passwordResetEmail({
            url: `${options.baseURL}/reset-password#${encodeURIComponent(token)}`,
          }),
          opaqueTokenExpiry(resetPasswordSeconds),
        ),
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (
          (ctx.path === "/oauth2/create-client" || ctx.path === "/admin/oauth2/create-client") &&
          ctx.body?.scope === undefined
        ) {
          return { context: { body: { ...ctx.body, scope: oauthIdentityScopes.join(" ") } } };
        }
        if (ctx.path && mailPaths.has(ctx.path) && !(await options.emailEnabled()))
          throw new APIError("SERVICE_UNAVAILABLE", { message: "Email delivery is disabled." });
        if (ctx.path === "/delete-user") {
          const current = await getSessionFromCtx(ctx, { disableCookieCache: true });
          if (current && (await options.isLastAdmin(current.user.id))) {
            throw new APIError("CONFLICT", {
              code: "LAST_ADMIN",
              message: "Promote another administrator before deleting this account.",
            });
          }
        }
        if (ctx.path === "/email-otp/send-verification-otp" && ctx.body?.type !== "sign-in")
          throw new APIError("BAD_REQUEST");
        if (
          ctx.path !== "/sign-up/email" &&
          ctx.path !== "/sign-in/social" &&
          ctx.path !== "/callback/:id"
        )
          return;
        const open = await options.isSetupOpen();
        if (open === undefined) throw new APIError("SERVICE_UNAVAILABLE");
        if (open)
          throw new APIError("CONFLICT", {
            code: installationRequired,
            message: "Complete administrator setup before registering.",
          });
      }),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url, token }) =>
        submitMail(user.email, verifyEmail({ url }), verificationExpiry(token), "if-enabled"),
    },
    user: {
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: ({ user, newEmail, url, token }) =>
          submitMail(
            user.email,
            changeEmailVerification({ url, newEmail }),
            verificationExpiry(token),
          ),
      },
      deleteUser: {
        enabled: true,
        deleteTokenExpiresIn: deleteAccountSeconds,
        sendDeleteAccountVerification: ({ user, url }) =>
          submitMail(
            user.email,
            deleteAccountVerification({ url }),
            opaqueTokenExpiry(deleteAccountSeconds),
          ),
        beforeDelete: async (user) => {
          const outcome = await options.deleteAccount(user.id);
          if (outcome === "last_admin") {
            throw new APIError("CONFLICT", {
              code: "LAST_ADMIN",
              message: "Promote another administrator before deleting this account.",
            });
          }
        },
        afterDelete: async (user) => {
          await options.afterDeleteUser?.(user.id);
        },
      },
    },
    ...(options.secondaryStorage ? { secondaryStorage: options.secondaryStorage } : {}),
    ...(options.secondaryStorage || options.cookieCacheMaxAge
      ? {
          session: {
            // Keep PostgreSQL auth_session rows authoritative for API key checks, counts, and audits.
            ...(options.secondaryStorage ? { storeSessionInDatabase: true } : {}),
            ...(options.cookieCacheMaxAge
              ? {
                  cookieCache: {
                    enabled: true,
                    maxAge: options.cookieCacheMaxAge,
                    strategy: "compact" as const,
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(options.rateLimitStorage ? { rateLimit: { customStorage: options.rateLimitStorage } } : {}),
    advanced: {
      cookiePrefix: sessionCookiePrefix(options.cookieDomain),
      ...(options.cookieDomain
        ? { crossSubDomainCookies: { enabled: true, domain: options.cookieDomain } }
        : {}),
      useSecureCookies: options.baseURL.startsWith("https:"),
    },
  });
}

export type OAuthVerificationResult =
  | { ok: true; userId: string; scopes: string[] }
  | { ok: false; status: 401 | 403; wwwAuthenticate: string };

export function createOAuthResourceVerifier(auth: ReturnType<typeof createAuth>, baseURL: string) {
  const resourceMetadataUrl = `${baseURL}/.well-known/oauth-protected-resource`;
  const defaultChallenge = `Bearer resource_metadata="${resourceMetadataUrl}"`;
  const actions = oauthProviderResourceClient(auth).getActions();

  return async function verifyOAuthRequest(request: Request): Promise<OAuthVerificationResult> {
    if (!request.headers.get("authorization")) {
      return { ok: false, status: 401, wwwAuthenticate: defaultChallenge };
    }
    try {
      const payload = await actions.verifyAccessTokenRequest(request, {
        verifyOptions: { audience: baseURL },
      });
      const userId = typeof payload.sub === "string" && payload.sub.trim() ? payload.sub : null;
      if (!userId) {
        return { ok: false, status: 401, wwwAuthenticate: defaultChallenge };
      }
      const scopes =
        typeof payload.scope === "string"
          ? payload.scope.split(/\s+/).filter(Boolean)
          : Array.isArray(payload.scp)
            ? payload.scp.filter((item): item is string => typeof item === "string")
            : [];
      if (!scopes.some((scope) => mcpDataScopes.has(scope))) return { ok: true, userId, scopes };

      const clientId = typeof payload.client_id === "string" ? payload.client_id : null;
      const { adapter } = await auth.$context;
      const consent =
        clientId &&
        (await adapter.findOne<{ scopes: string[] }>({
          model: "oauthConsent",
          where: [
            { field: "clientId", value: clientId },
            { field: "userId", value: userId },
          ],
        }));
      const granted = new Set(consent ? consent.scopes : []);
      return {
        ok: true,
        userId,
        scopes: scopes.filter((scope) => !mcpDataScopes.has(scope) || granted.has(scope)),
      };
    } catch (error) {
      const status =
        error instanceof APIError && error.statusCode === 403 ? (403 as const) : (401 as const);
      const header =
        error instanceof APIError && error.headers
          ? new Headers(error.headers).get("www-authenticate")
          : null;
      return {
        ok: false,
        status,
        wwwAuthenticate: header || defaultChallenge,
      };
    }
  };
}

export function createOAuthDiscoveryHandlers(auth: ReturnType<typeof createAuth>, baseURL: string) {
  const authorizationServer = oauthProviderAuthServerMetadata(auth);
  const openIdConfiguration = oauthProviderOpenIdConfigMetadata(auth);
  const protectedResourcePayload = JSON.stringify({
    resource: baseURL,
    authorization_servers: [baseURL],
    bearer_methods_supported: ["header"],
    scopes_supported: [...oauthScopes],
  });
  return {
    authorizationServer,
    openIdConfiguration,
    protectedResource: () =>
      new Response(protectedResourcePayload, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=300",
        },
      }),
  };
}
