import { m } from "@kipivo/i18n/messages";
import { Board } from "@kipivo/workbench";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AccountControls } from "../account/controls";
import type { DesktopAccount, DesktopAuthActivity } from "../account/use-session";
import { LocalFilesPanel } from "../files/panel";
import { useLocale } from "../preferences/locale";
import { isMacDesktop } from "../preferences/window";
import { FirstTaskForm } from "./first-task";
import { SidebarToggle, useSidebar, WorkspaceSidebar, type WorkspaceSection } from "./sidebar";
import { readStartupPage } from "./use-preferences";

function focusSection(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "start", inline: "nearest" });
}

export default function SignedInWorkbench({
  account,
  activity,
  error,
  onSignOut,
  onAccountChange,
}: {
  account: DesktopAccount;
  activity: DesktopAuthActivity;
  error: string | null;
  onSignOut: () => Promise<void>;
  onAccountChange: (account: DesktopAccount | null) => void;
}) {
  const { locale } = useLocale();
  const overlay = isMacDesktop();
  const { compact, toggle } = useSidebar(overlay);
  const [currentSection, setCurrentSection] = useState<WorkspaceSection>(readStartupPage);
  const workbench = useRef<HTMLElement>(null);
  const laneRefs = {
    todo: useRef<HTMLElement>(null),
    active: useRef<HTMLElement>(null),
    done: useRef<HTMLElement>(null),
  };

  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      workbench.current?.focus({ preventScroll: true });
    }
  }, []);

  function selectSection(section: WorkspaceSection) {
    const lane = section === "overview" || section === "files" ? null : laneRefs[section].current;
    // Make the destination visible before moving keyboard focus to it.
    flushSync(() => setCurrentSection(section === "files" || lane ? section : "overview"));
    focusSection(lane ?? workbench.current);
  }

  const toggleButton = toggle && (
    <SidebarToggle compact={compact} onToggle={toggle} tooltipSide={overlay ? "bottom" : "right"} />
  );

  return (
    <div className="workspace-shell flex min-h-dvh flex-col">
      <button
        type="button"
        onClick={() => focusSection(workbench.current)}
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 in-data-[desktop-titlebar=overlay]:focus:top-12 focus:z-30 focus:rounded-control focus:bg-background focus:px-3 focus:py-2"
      >
        {m.skipToContent({}, { locale })}
      </button>
      {overlay && (
        <header
          data-tauri-drag-region
          className="sticky top-0 z-20 flex h-11 shrink-0 items-center border-b bg-background pl-[calc(var(--desktop-titlebar-inset)+0.5rem)] select-none"
        >
          {toggleButton}
        </header>
      )}
      <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)]">
        <WorkspaceSidebar
          compact={compact}
          currentSection={currentSection}
          onSelectSection={selectSection}
          toggleButton={overlay ? null : toggleButton}
        >
          <AccountControls
            locale={locale}
            account={account}
            activity={activity}
            error={error}
            compact={compact}
            onSignOut={onSignOut}
            onAccountChange={onAccountChange}
          />
        </WorkspaceSidebar>
        <main
          ref={workbench}
          tabIndex={-1}
          aria-label={(currentSection === "files" ? m.desktopFilesTitle : m.workbenchTitle)(
            {},
            { locale },
          )}
          className="@container/workspace mx-auto w-full min-w-0 max-w-workspace px-4 py-5 outline-none sm:px-6 sm:py-7 lg:px-8 in-data-[desktop-titlebar=overlay]:scroll-mt-11 [&_section[tabindex]]:scroll-mt-3 in-data-[desktop-titlebar=overlay]:[&_section[tabindex]]:scroll-mt-14"
        >
          <div hidden={currentSection === "files"}>
            <Board
              key={account.id}
              scope={`desktop:account:${account.id}`}
              locale={locale}
              renderFirstTask={(add) => <FirstTaskForm locale={locale} onAdd={add} />}
              laneRefs={laneRefs}
              description={m.desktopBoardDescription({}, { locale })}
            />
          </div>
          {currentSection === "files" && <LocalFilesPanel locale={locale} />}
        </main>
      </div>
    </div>
  );
}
