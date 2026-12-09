// Expanded (inline editing) presentation of one external editor: header with
// drag handle + name + status pill + remove + switch, side-by-side Display Name
// and Command Template fields, placeholder chips + Check CLI & Done bar, and a
// full-width resolved-path or validation/missing banner.

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "@/features/terminal/agentRowParts";
import { CheckIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";
import { bin, isEditorValid } from "./editorDraft";
import { EditorStatusPill, type EditorRowProps } from "./editorRowParts";

const PLACEHOLDERS = ["{file}", "{repo}", "{line}"] as const;

export function EditorRowEditor({
  editor,
  saving,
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
  const nameId = useId();
  const commandId = useId();
  const label = editor.name.trim() || t("externalEditors.fallbackLabel");
  const invalid = !isEditorValid(editor);
  const { status, resolvedPath } = availability;
  const checking = status === "checking";
  const found = status === "found";
  const missing = status === "missing";
  const commandBin = bin(editor.command) || editor.command;

  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <DragHandle label={label} onPointerDown={onHandleDown} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span
            className={cn(
              "max-w-[240px] truncate text-[13.5px] font-semibold",
              editor.name.trim()
                ? "text-neutral-900 dark:text-white"
                : "italic text-neutral-400 dark:text-neutral-500",
            )}
          >
            {editor.name.trim() || t("externalEditors.untitled")}
          </span>
          <EditorStatusPill editor={editor} availability={availability} />
          {editor.builtin && (
            <span className="shrink-0 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400">
              {t("externalEditors.builtinBadge")}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <RowIconButton
            label={t("externalEditors.removeItem", { label })}
            title={t("externalEditors.remove")}
            onClick={onDelete}
            danger
          >
            <TrashIcon strokeWidth={1.7} className="h-4 w-4" />
          </RowIconButton>
          <EnableSwitch
            enabled={editor.enabled}
            label={label}
            title={
              editor.enabled
                ? t("externalEditors.shownInMenus")
                : t("externalEditors.hiddenFromMenus")
            }
            onClick={onToggleEnabled}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[180px_1fr]">
        <div>
          <label
            htmlFor={nameId}
            className="mb-1.5 block text-[11px] font-semibold text-neutral-500 dark:text-neutral-400"
          >
            {t("externalEditors.nameLabel")}
          </label>
          <input
            id={nameId}
            value={editor.name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder={t("externalEditors.namePlaceholder")}
            aria-label={t("externalEditors.nameAria")}
            spellCheck={false}
            className={cn(
              "h-8 w-full rounded-md border bg-black/[0.025] px-2.5 text-[12.5px] text-neutral-900 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.05] dark:text-white dark:focus:bg-neutral-900/60",
              editor.name.trim()
                ? "border-black/[0.12] dark:border-white/[0.12]"
                : "border-rose-400/70",
            )}
          />
        </div>
        <div>
          <label
            htmlFor={commandId}
            className="mb-1.5 block text-[11px] font-semibold text-neutral-500 dark:text-neutral-400"
          >
            {t("externalEditors.commandLabel")}
          </label>
          <input
            id={commandId}
            value={editor.command}
            onChange={(e) => onCommandChange(e.target.value)}
            placeholder={t("externalEditors.commandPlaceholder")}
            aria-label={t("externalEditors.commandAria")}
            spellCheck={false}
            className={cn(
              "h-8 w-full rounded-md border bg-black/[0.025] px-2.5 font-mono text-[12px] text-neutral-800 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.05] dark:text-neutral-100 dark:focus:bg-neutral-900/60",
              editor.command.trim()
                ? "border-black/[0.12] dark:border-white/[0.12]"
                : "border-rose-400/70",
            )}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <span>{t("externalEditors.placeholdersLabel")}</span>
          {PLACEHOLDERS.map((token) => (
            <code
              key={token}
              className="rounded border border-black/[0.08] bg-black/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-neutral-700 dark:border-white/[0.08] dark:bg-white/[0.06] dark:text-neutral-200"
            >
              {token}
            </code>
          ))}
          <span>{t("externalEditors.lineOptionalNote")}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onCheck}
            disabled={checking || !editor.command.trim()}
            title={t("externalEditors.checkTitle")}
            className={cn(
              "inline-flex h-7 shrink-0 items-center justify-center rounded-md border border-black/[0.12] bg-black/[0.03] px-2.5 text-[12px] font-medium text-neutral-800 transition hover:bg-black/[0.06] active:scale-[0.97] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-neutral-100 dark:hover:bg-white/[0.1]",
              focusRing,
            )}
          >
            {checking ? t("externalEditors.checking") : t("externalEditors.checkCli")}
          </button>
          <button
            type="button"
            onClick={onDone}
            disabled={invalid || saving}
            className={cn(
              "inline-flex h-7 shrink-0 items-center justify-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent)] px-3 text-[12px] font-semibold text-white transition hover:brightness-110 active:scale-[0.97] disabled:cursor-default disabled:opacity-45 disabled:hover:brightness-100 disabled:active:scale-100",
              focusRing,
            )}
          >
            {t("externalEditors.done")}
          </button>
        </div>
      </div>

      {invalid ? (
        <div className="flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[12px] font-medium text-amber-600 dark:text-amber-400">
          <WarningIcon strokeWidth={1.8} className="h-3.5 w-3.5 shrink-0" />
          <span>{t("externalEditors.requiredWarning")}</span>
        </div>
      ) : found && resolvedPath ? (
        <div
          title={resolvedPath}
          className="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400"
        >
          <CheckIcon strokeWidth={2.2} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {t("externalEditors.resolvedPrefix")} {resolvedPath}
          </span>
        </div>
      ) : missing ? (
        <div className="flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[12px] font-medium text-amber-600 dark:text-amber-400">
          <WarningIcon strokeWidth={1.8} className="h-3.5 w-3.5 shrink-0" />
          <span>{t("externalEditors.notFoundWarning", { bin: commandBin })}</span>
        </div>
      ) : null}
    </div>
  );
}
