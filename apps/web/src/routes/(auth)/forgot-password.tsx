import { useLocale } from "@/features/i18n/locale";
import { PageTitle } from "@kipivo/ui/blocks/page";
import { m } from "@kipivo/i18n/messages";
import { createFileRoute } from "@tanstack/react-router";
import { authSearch, loadAuthSearch, SignInLink } from "@/features/account/auth-navigation";
import { EmailForm } from "@/features/account/email-form";

export const Route = createFileRoute("/(auth)/forgot-password")({
  beforeLoad: loadAuthSearch,
  staticData: { langSwitch: true },
  validateSearch: (input) => ({ ...authSearch(input), ...(input.error ? { failed: true } : {}) }),
  head: () => ({ meta: [{ title: m.forgotPasswordDocumentTitle() }] }),
  component: Screen,
});
function Screen() {
  useLocale();
  const failed = Route.useSearch({ select: (query) => query.failed });
  const search = Route.useRouteContext({ select: (context) => context.authSearch });
  return (
    <>
      <PageTitle>{m.forgotPasswordHeading()}</PageTitle>
      <p className="mt-2 text-sm text-muted-foreground">{m.forgotPasswordIntro()}</p>
      <EmailForm method="reset" {...search} linkFailed={failed} />
      <SignInLink {...search} label={m.authBackToSignIn()} />
    </>
  );
}
