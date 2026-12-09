// Compact (collapsed) presentation of one external editor: reorder grip,
// stacked name + status pill over command template, hover/focus Edit + Remove
// buttons, and right-aligned enable switch.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "@/features/terminal/agentRowParts";
import { EditIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";
import { isEditorValid } from "./editorDraft";
import { EditorStatusPill, type EditorRowProps } from "./editorRowParts";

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

  return (
    <div className="group/row flex items-center gap-3 px-3.5 py-2.5">
      <DragHandle label={label} onPointerDown={onHandleDown} />

      <button
        type="button"
        onClick={onEdit}
        className="flex min-w-0 flex-1 flex-col items-start rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
      >
        <div className="flex flex-wrap items-center gap-2">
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
          {invalid ? (
            <span
              role="img"
              aria-label={t("externalEditors.incompleteAria")}
              title={t("externalEditors.requiredWarning")}
              className="grid h-4 w-4 shrink-0 place-items-center text-amber-500"
            >
              <WarningIcon strokeWidth={1.9} className="h-3.5 w-3.5" />
            </span>
          ) : (
            <EditorStatusPill editor={editor} availability={availability} />
          )}
          {editor.builtin && (
            <span className="shrink-0 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400">
              {t("externalEditors.builtinBadge")}
            </span>
          )}
        </div>
        <span className="mt-0.5 w-full truncate font-mono text-[11.5px] text-neutral-500 dark:text-neutral-400">
          {editor.command}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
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
  );
}
