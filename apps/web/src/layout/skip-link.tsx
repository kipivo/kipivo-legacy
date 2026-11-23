export function SkipLink({ target, label }: { target: string; label: string }) {
  return (
    <a
      href={`#${target}`}
      className="control-focus fixed top-2 left-2 z-10 -translate-y-[180%] rounded-sm bg-card p-2 focus:translate-y-0 pointer-coarse:min-h-11"
    >
      {label}
    </a>
  );
}
