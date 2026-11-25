import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "@kipivo/ui/icons";
import { Button } from "@kipivo/ui/components/button";
import { useHydrated } from "@tanstack/react-router";
import { useState } from "react";
import { useSidebarStore } from "@/store/sidebar";

export function SidebarToggle({ collapsed }: { collapsed: boolean }) {
  const hydrated = useHydrated();
  // Enable the width transition on the first user toggle.
  const [motionReady, setMotionReady] = useState(false);
  const toggle = useSidebarStore((state) => state.toggle);
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground"
      aria-label={label}
      title={label}
      aria-expanded={!collapsed}
      aria-controls="workspace-sidebar"
      data-motion-ready={motionReady || undefined}
      disabled={!hydrated}
      onClick={() => {
        setMotionReady(true);
        toggle();
      }}
    >
      <PanelLeftCloseIcon size={16} aria-hidden="true" className="sidebar-collapsed:hidden" />
      <PanelLeftOpenIcon size={16} aria-hidden="true" className="hidden sidebar-collapsed:block" />
    </Button>
  );
}
