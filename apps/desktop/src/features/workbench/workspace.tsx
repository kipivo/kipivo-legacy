import { m } from "@kipivo/i18n/messages";
import { SidebarMenuItem } from "@kipivo/ui/components/sidebar";
import { Board } from "@kipivo/workbench";
import { useRef, useState } from "react";
import { AccountControls } from "../account/controls";
import type { DesktopAccount, DesktopAuthActivity } from "../account/use-session";
import { LocalFilesPanel } from "../files/panel";
import { AppearanceDialog } from "../preferences/dialog";
import { useLocale } from "../preferences/locale";
import { useSidebar, WorkspaceSidebar, type WorkspaceSection } from "./sidebar";

export default function SignedInWorkbench({
  account,
  activity,
  error,
  onSignOut,
}: {
  account: DesktopAccount;
  activity: DesktopAuthActivity;
  error: string | null;
  onSignOut: () => Promise<void>;
}) {
  const locale = useLocale();
  const { compact, toggle } = useSidebar();
  const [currentSection, setCurrentSection] = useState<WorkspaceSection>("overview");
  const workbench = useRef<HTMLElement>(null);
  const laneRefs = {
    todo: useRef<HTMLElement>(null),
    active: useRef<HTMLElement>(null),
    done: useRef<HTMLElement>(null),
  };

  function selectSection(section: WorkspaceSection) {
    if (section === "files") {
      setCurrentSection("files");
      workbench.current?.focus({ preventScroll: true });
      return;
    }
    const lane = section === "overview" ? null : laneRefs[section].current;
    const target = lane ?? workbench.current;
    setCurrentSection(lane ? section : "overview");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }

  return (
    <div className="workspace-shell grid min-h-dvh grid-cols-[auto_minmax(0,1fr)]">
      <button
        type="button"
        onClick={() => selectSection("overview")}
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-20 focus:rounded-control focus:bg-background focus:px-3 focus:py-2"
      >
        {m.skipToContent({}, { locale })}
      </button>
      <WorkspaceSidebar
        compact={compact}
        currentSection={currentSection}
        onSelectSection={selectSection}
        onToggle={toggle}
      >
        <SidebarMenuItem>
          <AppearanceDialog />
        </SidebarMenuItem>
        <SidebarMenuItem>
          <AccountControls
            locale={locale}
            account={account}
            activity={activity}
            compact={compact}
            onSignOut={onSignOut}
          />
        </SidebarMenuItem>
      </WorkspaceSidebar>
      <div className="flex min-w-0 flex-col">
        <div
          data-tauri-drag-region
          aria-hidden="true"
          className="sticky top-0 z-20 hidden h-9 shrink-0 select-none border-b border-border/50 bg-background/80 backdrop-blur-sm in-data-[desktop-titlebar=overlay]:block"
        />
        {error && (
          <div className="sticky top-0 z-10 border-b border-destructive/20 bg-background">
            <p
              role="alert"
              className="mx-auto w-full max-w-workspace px-4 py-2 text-xs font-medium text-destructive sm:px-6"
            >
              {error}
            </p>
          </div>
        )}
        <main
          ref={workbench}
          tabIndex={-1}
          className="@container/workspace mx-auto w-full max-w-workspace px-4 py-5 outline-none sm:px-6 sm:py-7 lg:px-8 [&_section[tabindex]]:scroll-mt-3"
        >
          {currentSection === "files" ? (
            <LocalFilesPanel locale={locale} />
          ) : (
            <Board
              scope="desktop"
              locale={locale}
              laneRefs={laneRefs}
              description={m.desktopBoardDescription({}, { locale })}
            />
          )}
        </main>
      </div>
    </div>
  );
}
