import { PlusIcon } from "@kipivo/ui/icons";
import { renderMarkup } from "@kipivo/i18n";
import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { cn } from "@kipivo/ui/lib/utils";
import {
  useCallback,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import { BoardToolbar } from "./toolbar";
import { QuickAdd } from "./quick-add";
import { laneCopy } from "./lane-copy";
import { Recovery } from "./recovery";
import { RestoreBoardButton } from "./restore";
import { TaskEditor, type Draft } from "./task-editor";
import { getDraftIssue, lanes, type Stage, type Task, type UpdateTasks } from "./tasks";
import { useBoard } from "./use-board";
import assembly from "./assembly.webp";

export type { Stage } from "./tasks";

export type BoardShortcutMatcher = (
  action: "createTask" | "discardDraft" | "clearTaskSearch",
  event: KeyboardEvent,
) => boolean;

const focusPanel =
  "relative isolate flex items-stretch overflow-hidden rounded-panel bg-plate text-on-plate dark:inset-ring dark:inset-ring-border before:absolute before:inset-0 before:-z-1 before:bg-[radial-gradient(circle,#ffffff21_0.7px,transparent_1px)] before:bg-size-[12px_12px] before:mask-[linear-gradient(90deg,transparent_24%,black_72%,transparent)]";
const focusContent =
  "flex min-w-0 flex-1 items-center gap-3 px-4 py-3 pr-[clamp(4.5rem,22%,10rem)] workspace-compact:px-3";
const focusTitle =
  "line-clamp-2 text-xl/6 font-semibold tracking-[-0.025em] wrap-anywhere workspace-compact:text-lg/[1.2]";

function saveTask(current: Task[], task: Task) {
  if (!current.some(({ id }) => id === task.id)) return [...current, task];
  return current.map((existing) => (existing.id === task.id ? task : existing));
}

type BoardViewProps = {
  description: string;
  locale?: Locale;
  matchesShortcut?: BoardShortcutMatcher;
  laneRefs?: Readonly<Record<Stage, Ref<HTMLElement>>>;
  renderFirstTask?: (add: (title: string) => Promise<boolean>) => ReactNode;
  renderTaskDetails?: (id: string) => ReactNode;
};

export type BoardModel = Omit<
  ReturnType<typeof useBoard>,
  "change" | "download" | "reset" | "restore"
> & {
  change: (update: UpdateTasks) => boolean | Promise<boolean>;
  download?: () => void;
  reset?: () => void;
  restore?: ReturnType<typeof useBoard>["restore"];
  saving?: boolean;
  taskError?: string;
};

export function Board({ scope, locale = "en", ...props }: BoardViewProps & { scope: string }) {
  const model = useBoard(scope, locale);
  return <BoardView {...props} locale={locale} model={model} />;
}

export function BoardView({
  description,
  locale = "en",
  matchesShortcut,
  laneRefs,
  renderFirstTask,
  renderTaskDetails,
  model,
  notice,
  loading,
  renderHeader,
}: BoardViewProps & {
  model: BoardModel;
  notice?: ReactNode;
  loading?: ReactNode;
  renderHeader?: (props: ComponentProps<typeof WorkspacePageHeader>) => ReactNode;
}) {
  const options = { locale };
  const { tasks, ready, warning, invalid, change, retry, download, reset, restore, saving } = model;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase(locale);
  const matches = (task: Task) =>
    task.title.toLocaleLowerCase(locale).includes(query) ||
    task.note.toLocaleLowerCase(locale).includes(query);
  const visibleTasks = query ? tasks.filter(matches) : tasks;
  const opener = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const firstTaskId = useRef<string | null>(null);
  const focusFirstTask = useCallback((button: HTMLButtonElement | null) => {
    if (button && button.dataset.taskId === firstTaskId.current) {
      firstTaskId.current = null;
      button.focus();
    }
  }, []);
  const active = tasks.find((task) => task.stage === "active");
  const focus = active ?? tasks.find((task) => task.stage === "todo");
  const done = tasks.filter((task) => task.stage === "done").length;
  const percent = tasks.length ? Math.round((100 * done) / tasks.length) : 0;
  const draftIssue = getDraftIssue(draft?.task, tasks);

  function openDraft(stage: Stage, trigger: HTMLElement, task?: Task) {
    opener.current = trigger;
    setDraft({ stage, task });
  }

  function changeDraft(update: (current: Task[]) => Task[]) {
    return change((current) => (getDraftIssue(draft?.task, current) ? undefined : update(current)));
  }

  async function addTask(task: Task) {
    const saved = await change((current) => saveTask(current, task));
    if (saved && query && !matches(task)) {
      setSearch((current) => (current === search ? "" : current));
    }
    return saved;
  }

  function addFirstTask(title: string) {
    const id = firstTaskId.current ?? crypto.randomUUID();
    firstTaskId.current = id;
    return addTask({ id, title, stage: "todo", note: "" });
  }

  const headerProps = {
    title: m.workbenchTitle({}, options),
    description: ready ? (
      description
    ) : warning || !loading ? (
      <span role={warning ? "alert" : "status"}>{warning || m.workbenchOpening({}, options)}</span>
    ) : undefined,
    action: ready ? (
      <Button
        ref={addButton}
        size="lg"
        variant={renderFirstTask && tasks.length === 0 ? "outline" : "default"}
        className="px-3 pointer-coarse:px-4"
        disabled={saving}
        onClick={(event) => openDraft("todo", event.currentTarget)}
      >
        <PlusIcon aria-hidden="true" />
        {m.workbenchNewTask({}, options)}
      </Button>
    ) : undefined,
  };
  const header = renderHeader ? (
    renderHeader(headerProps)
  ) : (
    <WorkspacePageHeader {...headerProps} />
  );

  if (!ready) {
    return (
      <>
        {header}
        {warning ? (
          <Recovery
            locale={locale}
            invalid={invalid}
            retry={retry}
            download={download}
            reset={reset}
            restore={restore}
          />
        ) : (
          loading
        )}
      </>
    );
  }

  return (
    <>
      {header}
      {notice}
      {tasks.length === 0 ? (
        <section className={`${focusPanel} min-h-24`} aria-labelledby="first-task-title">
          <img
            src={assembly}
            alt=""
            width="900"
            height="600"
            className={cn(
              "pointer-events-none absolute inset-y-0 right-2 -z-1 h-full w-[clamp(5rem,24%,14rem)] object-contain object-right mask-[linear-gradient(to_right,transparent,black_35%)]",
              renderFirstTask &&
                "workspace-compact:top-1 workspace-compact:h-12 workspace-compact:w-14",
            )}
          />
          <div
            className={cn(
              "flex min-w-0 flex-1 flex-col justify-center pr-[clamp(6rem,25%,14rem)]",
              renderFirstTask
                ? "gap-3 py-5 pl-5 workspace-compact:px-4 workspace-compact:py-4"
                : "gap-1 py-3 pl-4 workspace-compact:pl-3",
            )}
          >
            <h2 id="first-task-title" className={focusTitle}>
              {m.workbenchFirstTask({}, options)}
            </h2>
            {renderFirstTask ? (
              renderFirstTask(addFirstTask)
            ) : (
              <p className="max-w-[64ch] text-sm/5 text-[#e5d9cf]">
                {m.workbenchFirstTaskHint({}, options)}
              </p>
            )}
          </div>
        </section>
      ) : (
        <section
          className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 workspace-stacked:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] workspace-compact:grid-cols-1 workspace-compact:gap-0"
          aria-label={m.workbenchSummary({}, options)}
        >
          <section
            className={`${focusPanel} min-h-24 workspace-compact:min-h-20`}
            aria-labelledby="focus-title"
          >
            <img
              src={assembly}
              alt=""
              width="900"
              height="600"
              className="pointer-events-none absolute inset-y-0 right-1 -z-1 h-full w-[clamp(4.5rem,23%,11rem)] object-contain object-right mask-[linear-gradient(to_right,transparent,black_35%)] workspace-compact:w-24 workspace-compact:opacity-30"
            />
            <div className={focusContent}>
              <div className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center gap-1.5 text-xs/4 font-medium text-[#e5d9cf]">
                  <i aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand-amber" />
                  {(active
                    ? m.workbenchCurrentFocus
                    : focus
                      ? m.workbenchUpNext
                      : m.workbenchComplete)({}, options)}
                </span>
                <h2 id="focus-title" className={focusTitle}>
                  {focus?.title ?? m.workbenchCaughtUp({}, options)}
                </h2>
              </div>
              <button
                type="button"
                disabled={saving}
                className="inline-flex min-h-8 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-control border border-[#707071] bg-plate px-2.5
                  font-sans text-[13px]/4.5 font-medium text-on-plate hover:border-[#aaa4a0] hover:bg-[#29292b]
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-plate
                  pointer-coarse:min-h-11 workspace-compact:min-h-11 disabled:cursor-default disabled:opacity-60"
                onClick={(event) => openDraft(focus?.stage ?? "todo", event.currentTarget, focus)}
              >
                {(focus ? m.workbenchEditTask : m.workbenchAddATask)({}, options)}
              </button>
            </div>
          </section>
          <section
            className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 gap-y-1.5 rounded-panel border bg-card px-4 py-2.5 workspace-compact:flex
              workspace-compact:items-center workspace-compact:justify-between workspace-compact:gap-3
              workspace-compact:rounded-none workspace-compact:border-0 workspace-compact:border-b
              workspace-compact:bg-transparent workspace-compact:px-0 workspace-compact:py-2"
            aria-labelledby="progress-title"
          >
            <h2
              id="progress-title"
              className="text-sm/[1.4] font-semibold workspace-compact:sr-only"
            >
              {m.workbenchProgress({}, options)}
            </h2>
            <p className="text-2xl/none font-semibold tracking-[-0.03em] tabular-nums workspace-compact:hidden">
              {percent}
              <span className="ml-0.5 text-sm font-medium text-muted-foreground">%</span>
            </p>
            <progress
              className="col-span-full block h-2 w-full appearance-none border-0 bg-[color-mix(in_oklab,var(--border),var(--input)_18%)]
                mask-[repeating-linear-gradient(to_right,black_0,black_calc(2.5%-2px),transparent_calc(2.5%-2px),transparent_2.5%)]
                workspace-compact:order-1 workspace-compact:h-1.5 workspace-compact:flex-[0_0_28%]
                workspace-compact:overflow-hidden workspace-compact:rounded-[3px] workspace-compact:mask-none
                [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:block
                [&::-webkit-progress-value]:h-full [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
              aria-label={m.workbenchCompletion({}, options)}
              value={done}
              max={tasks.length || 1}
            />
            <p className="col-span-full text-[13px]/4.5 text-muted-foreground workspace-compact:text-xs/4">
              {renderMarkup(m.workbenchTasksComplete({ done, total: tasks.length }, options), {
                count: (children) => (
                  <strong className="font-semibold text-foreground">{children}</strong>
                ),
              })}
            </p>
          </section>
        </section>
      )}
      <section className="mt-5 workspace-compact:mt-3" aria-labelledby="board-title">
        <BoardToolbar
          locale={locale}
          matchesShortcut={matchesShortcut}
          search={search}
          onSearch={setSearch}
          visible={visibleTasks.length}
          total={tasks.length}
          emptyAction={restore && <RestoreBoardButton locale={locale} restore={restore} />}
        />
        {warning && (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {warning}
          </p>
        )}
        <div className="grid grid-cols-3 gap-3 workspace-stacked:grid-cols-1 workspace-compact:gap-2.5">
          {lanes.map((lane) => {
            const items = visibleTasks.filter((task) => task.stage === lane.id);
            const copy = laneCopy[lane.id];
            const label = copy.label({}, options);
            return (
              <section
                className={`flex min-w-0 flex-col rounded-panel border bg-workspace-lane px-2 pb-2 ${tasks.length === 0 ? "not-has-[form]:pb-0" : ""}`}
                key={lane.id}
                ref={laneRefs?.[lane.id]}
                tabIndex={laneRefs ? -1 : undefined}
                aria-labelledby={"console-" + lane.id}
              >
                <QuickAdd
                  laneLabel={label}
                  locale={locale}
                  matchesShortcut={matchesShortcut}
                  disabled={Boolean(saving)}
                  add={(id, title) => addTask({ id, stage: lane.id, title, note: "" })}
                >
                  <i
                    className={`relative size-[13px] shrink-0 rounded-full ${lane.marker}`}
                    aria-hidden="true"
                  />
                  <h3
                    className="text-sm/4.5 font-[620] tracking-[-0.016em]"
                    id={"console-" + lane.id}
                  >
                    {label}
                  </h3>
                  <span className="rounded-[5px] border px-[5px] py-px font-mono text-[11px]/[15px] text-muted-foreground">
                    {items.length}
                  </span>
                </QuickAdd>
                {items.length ? (
                  <ul className="grid gap-1.5 workspace-stacked:grid-cols-2 [@container_workspace_(max-width:29rem)]:grid-cols-1">
                    {items.map((task) => (
                      <li key={task.id} className="min-w-0 only:col-span-full">
                        <button
                          ref={renderFirstTask ? focusFirstTask : undefined}
                          data-task-id={renderFirstTask ? task.id : undefined}
                          type="button"
                          disabled={saving}
                          className="control-focus block min-h-10 w-full cursor-pointer rounded-lg border bg-card px-3 py-2 text-left wrap-anywhere hover:border-input pointer-coarse:min-h-11 workspace-compact:min-h-11"
                          onClick={(event) => openDraft(lane.id, event.currentTarget, task)}
                        >
                          <strong className="line-clamp-2 text-sm/5 font-semibold tracking-[-0.012em]">
                            {task.title}
                          </strong>
                          {task.note && (
                            <span className="mt-0.5 line-clamp-2 text-[13px]/4.5 text-muted-foreground">
                              {task.note}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  tasks.length > 0 &&
                  !query && (
                    <p className="grid min-h-11 flex-1 place-items-center rounded-lg border border-dashed border-input px-3 py-3 text-center text-[13px]/5 text-muted-foreground workspace-compact:min-h-0 workspace-compact:place-items-start workspace-compact:border-0 workspace-compact:px-1 workspace-compact:py-0 workspace-compact:text-left">
                      {copy.empty({}, options)}
                    </p>
                  )
                )}
              </section>
            );
          })}
        </div>
      </section>
      {draft && (
        <TaskEditor
          locale={locale}
          draft={draft}
          close={() => {
            if (!opener.current?.isConnected) opener.current = addButton.current;
            setDraft(null);
          }}
          returnFocus={opener}
          warning={model.taskError}
          draftIssue={draftIssue}
          save={async (task) => {
            if (!draft.task) return addTask(task);
            const saved = await changeDraft((current) =>
              current.map((existing) => (existing.id === task.id ? task : existing)),
            );
            if (saved && (draft.task.stage !== task.stage || (query && !matches(task))))
              opener.current = addButton.current;
            return saved;
          }}
          remove={async (id) => {
            const removed = await changeDraft((current) =>
              current.filter((task) => task.id !== id),
            );
            if (removed) opener.current = addButton.current;
            return removed;
          }}
        >
          {draft.task && !draftIssue && renderTaskDetails?.(draft.task.id)}
        </TaskEditor>
      )}
    </>
  );
}
