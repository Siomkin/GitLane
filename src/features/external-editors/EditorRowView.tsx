// Compact (collapsed) presentation of one external editor: reorder grip,
// enable switch, editor name + command template, availability status badge,
// and hover/focus Edit + Remove buttons.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "@/features/terminal/agentRowParts";
import { EditIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";
import { bin, isEditorValid } from "./editorDraft";
import type { EditorRowProps } from "./EditorRow";

export function EditorRowView({
  editor,
  availability,
  onHandleDown,
  onEdit,
  onToggleEnabled,
  onDelete,
}: EditorRowProps) {
  const { t } = useTranslation("settings");
  const label = editor.name.trim() || t("externalEditors.fallbackLabel");
  const invalid = !isEditorValid(editor);
  const { status, resolvedPath } = availability;
  const found = status === "found";
  const missing = status === "missing";
  const showStatus = !invalid && status !== "unchecked";
  const commandBin = bin(editor.command) || editor.command;

  const statusTitle = found
    ? resolvedPath
      ? t("externalEditors.detectedTitle", { path: resolvedPath })
      : t("externalEditors.detectedWithoutPathTitle", { bin: commandBin })
    : missing
      ? t("externalEditors.notFoundTitle", { bin: commandBin })
      : t("externalEditors.resolving");

  return (
    <div className="group/row flex h-[46px] items-center gap-2 pl-1 pr-2">
      <DragHandle label={label} onPointerDown={onHandleDown} revealOnHover />
      <EnableSwitch
        enabled={editor.enabled}
        label={label}
        title={editor.enabled ? t("externalEditors.shownInMenus") : t("externalEditors.hiddenFromMenus")}
        onClick={onToggleEnabled}
      />

      <button
        type="button"
        onClick={onEdit}
        className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
      >
        <span
          className={cn(
            "max-w-[240px] shrink-0 truncate text-[14px] font-semibold",
            editor.name.trim()
              ? "text-neutral-900 dark:text-white"
              : "italic text-neutral-400 dark:text-neutral-500",
          )}
        >
          {editor.name.trim() || t("externalEditors.untitled")}
        </span>
        {editor.builtin && (
          <span className="shrink-0 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400">
            {t("externalEditors.builtinBadge")}
          </span>
        )}
        <span className="min-w-0 truncate font-mono text-[12.5px] text-neutral-400 dark:text-neutral-500">
          {editor.command}
        </span>
      </button>

      {invalid ? (
        <span
          role="img"
          aria-label={t("externalEditors.incompleteAria")}
          title={t("externalEditors.requiredWarning")}
          className="grid h-4 w-4 shrink-0 place-items-center text-amber-500"
        >
          <WarningIcon strokeWidth={1.9} className="h-3.5 w-3.5" />
        </span>
      ) : showStatus ? (
        <span
          title={statusTitle}
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium",
            found
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : missing
                ? "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400"
                : "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              found
                ? "bg-emerald-500"
                : missing
                  ? "bg-neutral-400 dark:bg-neutral-500"
                  : "animate-pulse bg-neutral-400",
            )}
          />
          {found
            ? t("externalEditors.detected")
            : missing
              ? t("externalEditors.notFound")
              : t("externalEditors.checking")}
        </span>
      ) : null}

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100">
        <RowIconButton
          label={t("externalEditors.editItem", { label })}
          title={t("externalEditors.edit")}
          onClick={onEdit}
        >
          <EditIcon strokeWidth={1.7} className="h-4 w-4" />
        </RowIconButton>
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
  );
}
