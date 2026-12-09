// The "External Editors" settings panel: CRUD + drag-to-reorder editor for
// built-in presets and custom command templates (`{file}`, `{repo}`, `{line}`),
// with a live Context Menu Order preview and instant persistence per action.

import { Trans, useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useListReorder } from "@/components/ui/useListReorder";
import { PlusIcon } from "@/components/ui/icons";
import { getAvailableEditors } from "@/store/externalEditors";
import { isEditorValid } from "./editorDraft";
import { EditorRow } from "./EditorRow";
import { useExternalEditorDraft } from "./useExternalEditorDraft";

export function ExternalEditorsSettings() {
  const { t } = useTranslation("settings");
  const editor = useExternalEditorDraft();
  const { draft, loading, error, saving, lastUsedEditorId } = editor;

  const layoutKey = draft
    .map((item) => `${item.id}${editor.isEditing(item.id) ? "*" : ""}`)
    .join(" ");
  const { draggingId, registerEl, startDrag } = useListReorder(
    draft.map((item) => item.id),
    editor.move,
    layoutKey,
  );

  // Mirror the file context menu order (enabled + detected, last-used first).
  const menuOrder = getAvailableEditors(
    draft.map((item) => ({
      ...item,
      available: isEditorValid(item) && editor.availabilityOf(item).status === "found",
    })),
    lastUsedEditorId,
  );

  return (
    <div className="flex h-full w-full flex-col">
      <div className="-mx-1 flex flex-none items-start justify-between gap-4 bg-white px-1 pb-5 pt-1 dark:bg-neutral-800">
        <div className="min-w-0">
          <h2 className="text-[30px] font-bold tracking-tight text-neutral-900 dark:text-white">
            {t("externalEditors.heading")}
          </h2>
          <p className="mt-2 max-w-[540px] text-[14.5px] leading-relaxed text-neutral-500 text-pretty dark:text-neutral-400">
            {t("externalEditors.description")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1.5">
          <button
            type="button"
            onClick={editor.reset}
            disabled={saving}
            className={cn(
              "h-9 rounded-lg border border-black/[0.1] px-3.5 text-[13px] font-semibold text-neutral-600 transition hover:bg-black/[0.04] hover:text-neutral-900 disabled:opacity-40 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.06] dark:hover:text-white",
              focusRing,
            )}
          >
            {t("externalEditors.resetToDefaults")}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto pb-9 pr-2">
        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-[12.5px] text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {menuOrder.length > 0 && (
          <div className="mb-4 rounded-xl border border-black/[0.07] bg-black/[0.02] px-4 py-3.5 dark:border-white/[0.08] dark:bg-black/20">
            <div className="mb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
              {t("externalEditors.menuOrderHeading")}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {menuOrder.map((item) => {
                const isLastUsed = item.id === lastUsedEditorId;
                return (
                  <span
                    key={item.id}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] font-medium text-neutral-800 dark:text-neutral-100",
                      isLastUsed
                        ? "border-[var(--accent)]/35 bg-[var(--accent-soft)]"
                        : "border-black/[0.08] bg-white dark:border-white/[0.08] dark:bg-white/[0.06]",
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>{item.name}</span>
                    {isLastUsed && (
                      <span className="text-[10.5px] text-[var(--accent)]">
                        · {t("externalEditors.lastUsed")}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {!error && draft.length === 0 && !loading && (
          <div className="mb-3 rounded-xl border border-black/[0.07] bg-black/[0.02] p-5 text-[13px] leading-relaxed text-neutral-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-400">
            <Trans
              t={t}
              i18nKey="externalEditors.empty"
              components={{ strong: <span className="font-semibold" /> }}
            />
          </div>
        )}

        <div className="flex flex-col gap-2">
          {draft.map((item) => (
            <EditorRow
              key={item.id}
              editor={item}
              editing={editor.isEditing(item.id)}
              saving={saving}
              availability={editor.availabilityOf(item)}
              dragging={draggingId === item.id}
              registerEl={registerEl(item.id)}
              onHandleDown={startDrag(item.id)}
              onEdit={() => editor.startEdit(item.id)}
              onDone={() => void editor.commitEdit(item.id)}
              onToggleEnabled={() => editor.toggleEnabled(item.id)}
              onNameChange={(value) => editor.updateName(item.id, value)}
              onCommandChange={(value) => editor.editCommand(item.id, value)}
              onCheck={() => void editor.checkEditor(item.id)}
              onDelete={() => editor.confirmDelete(item)}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={editor.add}
          className={cn(
            "mt-2.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-black/15 text-[13px] font-medium text-neutral-500 transition hover:border-black/25 hover:text-neutral-700 dark:border-white/15 dark:text-neutral-400 dark:hover:border-white/25 dark:hover:text-neutral-200",
            focusRing,
          )}
        >
          <PlusIcon strokeWidth={1.8} className="h-4 w-4" />
          {t("externalEditors.addEditor")}
        </button>
      </div>
    </div>
  );
}
