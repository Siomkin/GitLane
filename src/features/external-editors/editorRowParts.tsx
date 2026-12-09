// Shared types and status pill for external-editor rows (`EditorRowView` and
// `EditorRowEditor`). Kept as a leaf module so `EditorRow` -> view/editor
// imports remain acyclic.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { ExternalEditor } from "@/lib/api";
import { bin, type EditorAvailability } from "./editorDraft";

export interface EditorRowProps {
  editor: ExternalEditor;
  editing: boolean;
  saving: boolean;
  availability: EditorAvailability;
  dragging: boolean;
  registerEl: (el: HTMLElement | null) => void;
  onHandleDown: (e: React.PointerEvent) => void;
  onEdit: () => void;
  onDone: () => void;
  onToggleEnabled: () => void;
  onNameChange: (value: string) => void;
  onCommandChange: (value: string) => void;
  onCheck: () => void;
  onDelete: () => void;
}

export function EditorStatusPill({
  editor,
  availability,
}: {
  editor: ExternalEditor;
  availability: EditorAvailability;
}) {
  const { t } = useTranslation("settings");
  const { status, resolvedPath } = availability;
  if (status === "unchecked") return null;

  const found = status === "found";
  const missing = status === "missing";
  const commandBin = bin(editor.command) || editor.command;
  const title = found
    ? resolvedPath
      ? t("externalEditors.detectedTitle", { path: resolvedPath })
      : t("externalEditors.detectedWithoutPathTitle", { bin: commandBin })
    : missing
      ? t("externalEditors.notFoundTitle", { bin: commandBin })
      : t("externalEditors.resolving");

  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        found
          ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
          : "bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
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
  );
}
