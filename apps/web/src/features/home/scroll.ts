import { useEffect, useRef } from "react";

export function homeScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

export function useHomeScrollProgress() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const page = ref.current;
    if (!page) return;

    const targets = Array.from(page.querySelectorAll<HTMLElement>("[data-home-scroll]"));
    const motion = window.matchMedia(
      "(prefers-reduced-motion: no-preference) and (forced-colors: none)",
    );
    let frame: number | undefined;

    function update() {
      frame = undefined;
      if (!motion.matches) return;

      const viewportHeight = window.innerHeight;
      const start = viewportHeight * 0.8;
      // Leave shorter panels near the center, and give taller panels room to enter on phones.
      const progress = targets.map((target) => {
        const { top, height } = target.getBoundingClientRect();
        const end = Math.min(viewportHeight * 0.32, viewportHeight * 0.92 - height);
        return String(Math.max(0, Math.min(1, (start - top) / (start - end))));
      });

      targets.forEach((target, index) => {
        const value = progress[index];
        if (target.style.getPropertyValue("--home-scroll-progress") !== value) {
          target.style.setProperty("--home-scroll-progress", value);
        }
      });
    }

    function schedule() {
      if (frame === undefined && motion.matches) frame = requestAnimationFrame(update);
    }

    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resize?.observe(page);
    targets.forEach((target) => resize?.observe(target));
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    motion.addEventListener("change", schedule);
    schedule();

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      resize?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      motion.removeEventListener("change", schedule);
    };
  }, []);

  return ref;
}
