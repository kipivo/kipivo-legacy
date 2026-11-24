import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { useState, type ReactNode, type RefObject } from "react";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Input } from "@kipivo/ui/components/input";
import { Label } from "@kipivo/ui/components/label";
import { Textarea } from "@kipivo/ui/components/textarea";
import { NativeSelect, NativeSelectOption } from "@kipivo/ui/components/native-select";
import { laneCopy } from "./lane-copy";
import { lanes, type getDraftIssue, type Stage, type Task } from "./tasks";

export type Draft = { stage: Stage; task?: Task };
const draftIssueMessages = {
  changed: m.workbenchTaskChanged,
  removed: m.workbenchTaskRemoved,
};

export function TaskEditor({
  locale,
  draft,
  close,
  save,
  remove,
  returnFocus,
  warning,
  draftIssue,
  children,
}: {
  locale: Locale;
  draft: Draft;
  close: () => void;
  save: (task: Task) => boolean | Promise<boolean>;
  remove: (id: string) => boolean | Promise<boolean>;
  returnFocus: RefObject<HTMLElement | null>;
  warning?: string;
  draftIssue: ReturnType<typeof getDraftIssue>;
  children?: ReactNode;
}) {
  const [title, setTitle] = useState(draft.task?.title ?? "");
  const [taskId] = useState(() => draft.task?.id ?? crypto.randomUUID());
  const [titleInvalid, setTitleInvalid] = useState(false);
  const [note, setNote] = useState(draft.task?.note ?? "");
  const [stage, setStage] = useState(draft.stage);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<"save" | "remove">();
  const [pending, setPending] = useState(false);
  const options = { locale };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent
        finalFocus={returnFocus}
        showCloseButton={!pending}
        presentation="detail"
        closeLabel={m.actionClose({}, options)}
        className="sm:max-w-md md:grid-rows-[auto_minmax(0,1fr)] md:content-stretch md:gap-0 md:overflow-hidden md:p-0"
      >
        <DialogHeader className="md:border-b md:border-border md:p-6">
          <DialogTitle>
            {(draft.task ? m.workbenchEditTask : m.workbenchNewTask)({}, options)}
          </DialogTitle>
          <DialogDescription>
            {(draft.task ? m.workbenchEditTaskHint : m.workbenchCreateTaskHint)({}, options)}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4 md:min-h-0 md:grid-rows-[minmax(0,1fr)_auto] md:gap-0"
          aria-busy={pending}
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending || draftIssue) return;
            setPending(true);
            const saved = await save({
              id: taskId,
              title: title.trim(),
              note: note.trim(),
              stage,
            });
            setPending(false);
            if (saved) close();
            else setError("save");
          }}
        >
          <div className="grid content-start gap-4 md:overflow-y-auto md:p-6">
            <div className="grid gap-2">
              <Label htmlFor="task-title">{m.workbenchTitleField({}, options)}</Label>
              <Input
                id="task-title"
                required
                maxLength={140}
                disabled={pending}
                value={title}
                pattern="[\s\S]*\S[\s\S]*"
                aria-invalid={titleInvalid || undefined}
                aria-describedby={titleInvalid ? "task-title-error" : undefined}
                onInvalid={() => setTitleInvalid(true)}
                onChange={(event) => {
                  setTitle(event.currentTarget.value);
                  if (event.currentTarget.validity.valid) setTitleInvalid(false);
                }}
                placeholder={m.workbenchTitlePlaceholder({}, options)}
              />
              {titleInvalid && (
                <p id="task-title-error" className="text-sm text-destructive">
                  {m.workbenchTitleRequired({}, options)}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="task-notes">
                {m.workbenchNotes({}, options)}{" "}
                <span className="font-normal text-muted-foreground">
                  {m.workbenchOptional({}, options)}
                </span>
              </Label>
              <Textarea
                id="task-notes"
                maxLength={2000}
                disabled={pending}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="task-stage">{m.workbenchStatus({}, options)}</Label>
              <NativeSelect
                id="task-stage"
                className="w-full"
                disabled={pending}
                value={stage}
                onChange={(e) => setStage(e.target.value as Stage)}
              >
                {lanes.map((lane) => (
                  <NativeSelectOption key={lane.id} value={lane.id}>
                    {laneCopy[lane.id].label({}, options)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            {children}
            {(error || draftIssue) && (
              <p role="alert" className="text-sm text-destructive">
                {draftIssue
                  ? draftIssueMessages[draftIssue]({}, options)
                  : warning ||
                    (error === "save" ? m.workbenchSaveTaskError : m.workbenchDeleteTaskError)(
                      {},
                      options,
                    )}
              </p>
            )}
            {confirm && !draftIssue && (
              <p role="status" className="text-sm text-destructive">
                {m.workbenchConfirmDeletePrompt({}, options)}
              </p>
            )}
          </div>
          <DialogFooter className="[&_button]:min-h-9 pointer-coarse:[&_button]:min-h-11 md:m-0 md:rounded-none md:px-6">
            {draft.task && !draftIssue && (
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                className="sm:mr-auto"
                onClick={async () => {
                  if (!confirm) {
                    setConfirm(true);
                    return;
                  }
                  if (!draft.task || pending) return;
                  setPending(true);
                  const removed = await remove(draft.task.id);
                  setPending(false);
                  if (removed) close();
                  else setError("remove");
                }}
              >
                {(confirm ? m.workbenchConfirmDelete : m.workbenchDeleteTask)({}, options)}
              </Button>
            )}
            <Button type="button" variant="outline" disabled={pending} onClick={close}>
              {m.actionCancel({}, options)}
            </Button>
            <Button type="submit" disabled={pending || Boolean(draftIssue)}>
              {(draft.task ? m.workbenchSaveTask : m.workbenchCreateTask)({}, options)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
