import { Board } from "@kipivo/workbench";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/")({ component: Workbench });

function Workbench() {
  useEffect(() => {
    const appearance = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => document.documentElement.classList.toggle("dark", appearance.matches);
    applyTheme();
    appearance.addEventListener("change", applyTheme);
    return () => appearance.removeEventListener("change", applyTheme);
  }, []);
  return (
    <main className="workspace-shell @container/workspace mx-auto min-h-svh max-w-workspace px-6 py-6 md:px-10 md:py-8">
      <Board scope="desktop" description="Tasks are saved on this device." />
    </main>
  );
}
