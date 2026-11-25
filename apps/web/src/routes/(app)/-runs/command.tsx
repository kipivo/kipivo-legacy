import { CopyCommands } from "@/features/commands/copy-commands";

interface CommandProps {
  title: string;
  commands: string;
}

export function RunCommand({ title, commands }: CommandProps) {
  return (
    <div className="mt-3 rounded-lg bg-muted px-3 py-2">
      <div className="group/command flex flex-wrap items-center justify-between gap-2">
        <pre className="min-w-0 whitespace-pre-wrap break-all py-1 font-mono text-sm leading-relaxed group-has-[[data-copy-state=failed]]/command:hidden">
          <code>{commands}</code>
        </pre>
        <CopyCommands title={title} commands={commands} className="ml-auto" />
      </div>
    </div>
  );
}
