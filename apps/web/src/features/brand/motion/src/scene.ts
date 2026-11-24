import { duration } from "../mh.json";
import assembly from "./assembly.svg?raw";

const introDuration = 1.7;

export default function ({ root }: { root: HTMLElement }) {
  const svg = new DOMParser().parseFromString(assembly, "image/svg+xml").documentElement;
  svg.style.cssText = "display:block;width:100%;height:100%";
  svg.classList.add("timeline");
  root.append(svg);
  const animations = svg.getAnimations({ subtree: true });
  for (const animation of animations) animation.pause();
  return {
    prepareFrame(time: number) {
      const introTime = Math.max(0, Math.min(time, introDuration, duration - time));
      for (const animation of animations) animation.currentTime = introTime * 1000;
    },
    dispose() {
      svg.remove();
    },
  };
}
