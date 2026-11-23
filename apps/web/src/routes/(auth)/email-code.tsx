import { PageTitle } from "@kipivo/ui/blocks/page";
import { createFileRoute } from "@tanstack/react-router";
import { authSearch, loadAuthSearch, SignInLink } from "@/features/account/auth-navigation";
import { EmailForm } from "@/features/account/email-form";

export const Route = createFileRoute("/(auth)/email-code")({
  staticData: { lang: "en" },
  beforeLoad: loadAuthSearch,
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Sign in with a code | Kipivo" }] }),
  component: Screen,
});
function Screen() {
  const search = Route.useRouteContext({ select: (context) => context.authSearch });
  return (
    <>
      <PageTitle>Sign in with a code</PageTitle>
      <p className="mt-2 text-sm text-muted-foreground">
        Use the email address on your account. The six-digit code expires in five minutes.
      </p>
      <EmailForm method="code" {...search} />
      <SignInLink {...search} />
    </>
  );
}
