import { useEffect, useRef, useState } from "react";
import { homeSections, type HomeSectionId } from "./sections";

export function homeScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

export function useHomeScroll() {
  const pageRef = useRef<HTMLElement>(null);
  const [activeSection, setActiveSection] = useState<HomeSectionId | null>(null);

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;

    const sectionsFromBottom = homeSections
      .flatMap(({ id }) => {
        const element = document.getElementById(id);
        return element ? [{ id, element }] : [];
      })
      .reverse();
    const firstSection = sectionsFromBottom.at(-1);
    const lastSection = sectionsFromBottom[0];
    const scrollMargin = firstSection
      ? parseFloat(getComputedStyle(firstSection.element).scrollMarginTop) || 0
      : 0;
    const targets = Array.from(page.querySelectorAll<HTMLElement>("[data-home-scroll]"));
    const motion = window.matchMedia(
      "(prefers-reduced-motion: no-preference) and (forced-colors: none)",
    );
    let frame: number | undefined;
    let currentSection: HomeSectionId | null = null;

    function update() {
      frame = undefined;
      const viewportHeight = window.innerHeight;
      // Keep headings reached by an anchor jump inside the active area on shorter screens.
      const readingLine = Math.max(viewportHeight * 0.3, scrollMargin + 1);
      const atBottom =
        window.scrollY > 0 &&
        window.scrollY + viewportHeight >= document.documentElement.scrollHeight - 1;
      const nextSection =
        (atBottom
          ? lastSection
          : sectionsFromBottom.find(
              ({ element }) => element.getBoundingClientRect().top <= readingLine,
            )
        )?.id ?? null;
      if (nextSection !== currentSection) {
        currentSection = nextSection;
        setActiveSection(nextSection);
      }

      if (!motion.matches) return;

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
      if (frame === undefined) frame = requestAnimationFrame(update);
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

  return { pageRef, activeSection };
}
