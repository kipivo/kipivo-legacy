import { Wordmark } from "@kipivo/ui";
import { Page } from "@kipivo/ui/blocks/page";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import logo from "@assets/logo.svg?no-inline";
import { GuidePreferences } from "../../preferences";

export const Route = createFileRoute("/(legal)")({ component: LegalLayout });

function LegalLayout() {
  return (
    <>
      <header className="border-b border-border">
        <div className="page-gutter flex flex-wrap items-center justify-between gap-3 py-3">
          <a href="/" className="control-focus rounded-lg">
            <Wordmark logo={logo} name="Kipivo" variant="framed" />
          </a>
          <GuidePreferences />
        </div>
      </header>
      <Page className="[--page-max-width:48rem]">
        <Outlet />
      </Page>
    </>
  );
}
