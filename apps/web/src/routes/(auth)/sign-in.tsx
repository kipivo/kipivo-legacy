import { ChevronRightIcon } from "@kipivo/ui/icons";
import { renderMarkup } from "@kipivo/i18n";
import { buttonVariants } from "@kipivo/ui/components/button";
import { PageTitle } from "@kipivo/ui/blocks/page";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authRequest } from "@/features/account/auth-client";
import { afterSignIn, loadAuthSearch, socialAuthSearch } from "@/features/account/auth-navigation";
import { CredentialsForm } from "@/features/account/credentials-form";
import { PasskeySignIn } from "@/features/account/passkey-sign-in";
import { useAccountSession } from "@/features/account/session";
import { SocialSignIn } from "@/features/account/social-sign-in";
import { useEmailMethods } from "@/features/account/use-email-methods";
import { PolicyLinks } from "@/features/legal/links";
import { m } from "@kipivo/i18n/messages";

const emailMethodLink = cn(
  buttonVariants({ variant: "outline" }),
  "h-auto min-h-11 justify-between gap-2 border-input px-3.5 py-2 whitespace-normal",
);

export const Route = createFileRoute("/(auth)/sign-in")({
  beforeLoad: loadAuthSearch,
  staticData: { branded: true, langSwitch: true },
  validateSearch: socialAuthSearch,
  head: () => ({ meta: [{ title: m.signInDocumentTitle() }] }),
  component: SignInRoute,
});

function hasSignedOAuthQuery(search: string) {
  const params = new URLSearchParams(search);
  return Boolean(params.get("sig") && params.get("client_id") && params.get("response_type"));
}

function SignInRoute() {
  const error = Route.useSearch({ select: (query) => query.error });
  const search = Route.useRouteContext({ select: (context) => context.authSearch });
  const { session } = useAccountSession();
  const emailMethods = useEmailMethods();
  const [continuingOAuth, setContinuingOAuth] = useState(false);

  useEffect(() => {
    if (session.status !== "signed-in" || typeof window === "undefined") return;
    const raw = window.location.search.replace(/^\?/, "");
    if (!hasSignedOAuthQuery(raw)) return;
    setContinuingOAuth(true);
    void authRequest("/oauth2/continue", { body: { oauth_query: raw } })
      .then((res) => res.json() as Promise<{ url?: unknown }>)
      .then((data) => {
        if (typeof data.url === "string" && data.url) {
          window.location.assign(data.url);
        } else {
          setContinuingOAuth(false);
        }
      })
      .catch(() => {
        setContinuingOAuth(false);
      });
  }, [session.status]);

  if (session.status === "signed-in") {
    const raw = typeof window !== "undefined" ? window.location.search.replace(/^\?/, "") : "";
    if (continuingOAuth || hasSignedOAuthQuery(raw)) {
      return (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted/45 px-4 py-3 text-sm text-muted-foreground"
        >
          Continuing authorization…
        </p>
      );
    }
    return <Navigate {...afterSignIn(search)} replace />;
  }

  return (
    <>
      <PageTitle className="text-[clamp(2rem,4vw,2.5rem)] leading-[1.08]">
        {m.signInHeading()}
      </PageTitle>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        {search.authorize
          ? m.signInIntroDeviceAuthorization()
          : search.next === "/workbench"
            ? m.signInIntroWorkbench()
            : search.next === "/settings"
              ? m.signInIntroSettings()
              : search.next === "/files"
                ? m.signInIntroFiles()
                : search.next
                  ? m.signInIntroAdmin()
                  : m.signInIntroDefault()}
      </p>
      <CredentialsForm
        creating={false}
        passwordAction={
          emailMethods && (
            <Link
              to="/forgot-password"
              search={search}
              className="control-focus rounded-sm text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              {m.signInForgotPassword()}
            </Link>
          )
        }
      />
      <PasskeySignIn />
      <SocialSignIn returnTo="/sign-in" search={search} callbackError={error} />
      {emailMethods && (
        <nav aria-label={m.signInOtherMethodsLabel()} className="mt-6 grid gap-2.5">
          <p className="mb-0.5 flex items-center gap-3 text-center text-xs font-medium text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            {m.signInEmailHeading()}
          </p>
          <Link to="/magic-link" search={search} className={emailMethodLink}>
            {m.signInEmailLink()}
            <ChevronRightIcon aria-hidden="true" className="text-muted-foreground" />
          </Link>
          <Link to="/email-code" search={search} className={emailMethodLink}>
            {m.signInEmailCode()}
            <ChevronRightIcon aria-hidden="true" className="text-muted-foreground" />
          </Link>
        </nav>
      )}
      <p className="mt-6 border-t border-border pt-5 text-center text-sm leading-relaxed text-muted-foreground">
        {renderMarkup(m.signInSignUpPrompt(), {
          link: (chunks) => (
            <Link
              to="/sign-up"
              search={search}
              className="control-focus rounded-sm font-medium text-foreground underline underline-offset-4"
            >
              {chunks}
            </Link>
          ),
        })}
      </p>
      <PolicyLinks className="mt-3 justify-center" />
    </>
  );
}
