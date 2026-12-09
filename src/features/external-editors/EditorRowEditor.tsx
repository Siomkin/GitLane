// Expanded (editing) presentation of one external editor: name input + remove,
// command template input + live Check button, placeholder hint ({file}, {repo},
// {line}), status badge + resolvedPath display, and Done collapse button.

import { Trans, useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "@/features/terminal/agentRowParts";
import { TrashIcon, WarningIcon } from "@/components/ui/icons";
import { bin, isEditorValid } from "./editorDraft";
import type { EditorRowProps } from "./EditorRow";

export function EditorRowEditor({
  editor,
  availability,
  onHandleDown,
  onDone,
  onToggleEnabled,
  onNameChange,
  onCommandChange,
  onCheck,
  onDelete,
}: EditorRowProps) {
  const { t } = useTranslation("settings");
  const label = editor.name.trim() || t("externalEditors.fallbackLabel");
  const invalid = !isEditorValid(editor);
  const { status, resolvedPath } = availability;
  const checking = status === "checking";
  const found = status === "found";
  const missing = status === "missing";
  const showStatus = status !== "unchecked";
  const warn = invalid || missing;
  const commandBin = bin(editor.command) || editor.command;

  const statusTitle = found
    ? resolvedPath
      ? t("externalEditors.detectedTitle", { path: resolvedPath })
      : t("externalEditors.detectedWithoutPathTitle", { bin: commandBin })
    : missing
      ? t("externalEditors.notFoundTitle", { bin: commandBin })
      : t("externalEditors.resolving");

  return (
    <div className="flex flex-col gap-2 p-2.5">
      <div className="flex items-center gap-2">
        <DragHandle label={label} onPointerDown={onHandleDown} tall />
        <EnableSwitch
          enabled={editor.enabled}
          label={label}
          title={editor.enabled ? t("externalEditors.shownInMenus") : t("externalEditors.hiddenFromMenus")}
          onClick={onToggleEnabled}
        />
        <input
          value={editor.name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t("externalEditors.namePlaceholder")}
          aria-label={t("externalEditors.nameAria")}
          spellCheck={false}
          className={cn(
            "h-9 min-w-0 flex-1 rounded-lg border bg-black/[0.02] px-2.5 text-[13.5px] font-semibold text-neutral-900 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.04] dark:text-white dark:focus:bg-neutral-800",
            editor.name.trim() ? "border-transparent" : "border-rose-400/70",
          )}
        />
        {editor.builtin && (
          <span className="shrink-0 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400">
            {t("externalEditors.builtinBadge")}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <RowIconButton
            label={t("externalEditors.removeItem", { label })}
            title={t("externalEditors.remove")}
            onClick={onDelete}
            danger
          >
            <TrashIcon strokeWidth={1.7} className="h-4 w-4" />
          </RowIconButton>
        </div>
      </div>

      <div className="flex items-center gap-2 pl-[60px]">
        <input
          value={editor.command}
          onChange={(e) => onCommandChange(e.target.value)}
          placeholder={t("externalEditors.commandPlaceholder")}
          aria-label={t("externalEditors.commandAria")}
          spellCheck={false}
          className={cn(
            "h-9 min-w-0 flex-1 rounded-lg border bg-black/[0.02] px-2.5 font-mono text-[13px] text-neutral-700 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.04] dark:text-neutral-200 dark:focus:bg-neutral-800",
            editor.command.trim() ? "border-transparent" : "border-rose-400/70",
          )}
        />
        <button
          type="button"
          onClick={onCheck}
          disabled={checking || !editor.command.trim()}
          title={t("externalEditors.checkTitle")}
          className={cn(
            "inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-black/[0.1] bg-black/[0.03] px-3.5 text-[12.5px] font-medium text-neutral-700 transition hover:bg-black/[0.06] active:scale-[0.97] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.1]",
            focusRing,
          )}
        >
          {checking ? t("externalEditors.checking") : t("externalEditors.check")}
        </button>
      </div>

      <div className="pl-[60px] text-[12px] text-neutral-500 dark:text-neutral-400">
        <Trans
          t={t}
          i18nKey="externalEditors.placeholdersHint"
          components={{
            code: (
              <code className="rounded bg-black/[0.05] px-1 py-0.5 font-mono text-[11.5px] text-neutral-700 dark:bg-white/[0.08] dark:text-neutral-200" />
            ),
          }}
        />
      </div>

      <div className="flex items-center gap-2 pl-[60px]">
        {showStatus && (
          <div
            title={statusTitle}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium",
              found
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : missing
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                found ? "bg-emerald-500" : missing ? "bg-amber-500" : "animate-pulse bg-neutral-400",
              )}
            />
            {found
              ? t("externalEditors.detected")
              : missing
                ? t("externalEditors.notFound")
                : t("externalEditors.checking")}
          </div>
        )}
        {found && resolvedPath && (
          <span
            title={resolvedPath}
            className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-neutral-400 dark:text-neutral-500"
          >
            {resolvedPath}
          </span>
        )}
        <button
          type="button"
          onClick={onDone}
          className={cn(
            "ml-auto h-8 shrink-0 rounded-lg px-3.5 text-[12.5px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]",
            focusRing,
          )}
        >
          {t("externalEditors.done")}
        </button>
      </div>

      {warn && (
        <div className="flex items-center gap-1.5 pl-[60px] text-[12px] font-medium text-amber-600 dark:text-amber-400">
          <WarningIcon strokeWidth={1.8} className="h-3.5 w-3.5 shrink-0" />
          {invalid
            ? t("externalEditors.requiredWarning")
            : t("externalEditors.notFoundWarning", { bin: commandBin })}
        </div>
      )}
    </div>
  );
}
