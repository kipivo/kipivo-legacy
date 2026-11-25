import { defineCommand, renderUsage, type SubCommandsDef } from "citty";
import { parseArgs, type ParseArgsOptionDescriptor } from "node:util";

type StrictOption =
  | { type: "boolean"; short?: string; description: string }
  | { type: "string"; short?: string; description: string; valueHint?: string };

type StrictValues<T extends Record<string, StrictOption>> = {
  [K in keyof T]?: T[K]["type"] extends "boolean" ? boolean : string;
};

export function defineGroupCommand(
  meta: { name: string; description: string },
  subCommands: SubCommandsDef,
) {
  return defineCommand({
    meta,
    subCommands: Object.assign(Object.create(null), subCommands),
    async run({ cmd, rawArgs }) {
      if (rawArgs.every((arg) => arg.startsWith("-"))) console.log(await renderUsage(cmd));
    },
  });
}

export function defineStrictCommand<const T extends Record<string, StrictOption> = {}>({
  meta,
  args = {} as T,
  run,
}: {
  meta: { name: string; description: string };
  args?: T;
  run: (values: StrictValues<T>) => void | Promise<void>;
}) {
  const cittyArgs = {
    ...Object.fromEntries(
      Object.entries(args).map(([name, option]) => [
        name,
        {
          type: option.type,
          description: option.description,
          ...(option.short ? { alias: option.short } : {}),
          ...("valueHint" in option && option.valueHint ? { valueHint: option.valueHint } : {}),
        },
      ]),
    ),
    help: { type: "boolean" as const, alias: "h", description: "Show command help" },
  };
  const parseOptions: Record<string, ParseArgsOptionDescriptor> = {
    ...Object.fromEntries(
      Object.entries(args).map(([name, option]) => [
        name,
        { type: option.type, ...(option.short ? { short: option.short } : {}) },
      ]),
    ),
    help: { type: "boolean", short: "h" },
  };

  return defineCommand({
    meta,
    args: cittyArgs,
    async run({ cmd, rawArgs }) {
      const { values } = parseArgs({ args: rawArgs, options: parseOptions });
      if (values.help) {
        console.log(await renderUsage(cmd));
        return;
      }
      await run(values as StrictValues<T>);
    },
  });
}
