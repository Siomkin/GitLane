// The "External Editors" settings panel: CRUD + drag-to-reorder editor for
// built-in presets and custom command templates (`{file}`, `{repo}`, `{line}`).
// Draft state, live probing, and save/reset orchestration live in
// `useExternalEditorDraft`; each row is the presentational `EditorRow`.

import { Trans, useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useListReorder } from "@/components/ui/useListReorder";
import { PlusIcon } from "@/components/ui/icons";
import { EditorRow } from "./EditorRow";
import { useExternalEditorDraft } from "./useExternalEditorDraft";

export function ExternalEditorsSettings() {
  const { t } = useTranslation("settings");
  const editor = useExternalEditorDraft();
  const { draft, loading, error, saving, dirty, valid } = editor;

  const layoutKey = draft
    .map((item) => `${item.id}${editor.isEditing(item.id) ? "*" : ""}`)
    .join(" ");
  const { draggingId, registerEl, startDrag } = useListReorder(
    draft.map((item) => item.id),
    editor.move,
    layoutKey,
  );

  const saveDisabled = !dirty || !valid || saving;

  return (
    <div className="flex h-full w-full flex-col">
      <div className="-mx-1 flex flex-none items-start justify-between gap-4 bg-white px-1 pb-5 pt-1 dark:bg-neutral-800">
        <div className="min-w-0">
          <h2 className="text-[30px] font-bold tracking-tight text-neutral-900 dark:text-white">
            {t("externalEditors.heading")}
          </h2>
          <p className="mt-2 max-w-[560px] text-[15px] text-neutral-500 text-pretty dark:text-neutral-400">
            {t("externalEditors.description")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1.5">
          <button
            type="button"
            onClick={editor.reset}
            disabled={saving}
            className={cn(
              "h-9 rounded-lg px-3.5 text-[13px] font-semibold text-neutral-500 transition hover:bg-black/[0.04] hover:text-neutral-800 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            {t("externalEditors.resetToDefaults")}
          </button>
          <button
            type="button"
            disabled={saveDisabled}
            onClick={() => void editor.save()}
            className={cn(
              "h-9 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.97] disabled:cursor-default disabled:opacity-45 disabled:hover:brightness-100 disabled:active:scale-100",
              focusRing,
            )}
          >
            {saving ? t("externalEditors.saving") : t("externalEditors.saveEditors")}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto pb-9 pr-2">
        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-[12.5px] text-rose-600 dark:text-rose-400">
            {error}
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

        <div className="flex flex-col gap-1">
          {draft.map((item) => (
            <EditorRow
              key={item.id}
              editor={item}
              editing={editor.isEditing(item.id)}
              availability={editor.availabilityOf(item)}
              dragging={draggingId === item.id}
              registerEl={registerEl(item.id)}
              onHandleDown={startDrag(item.id)}
              onEdit={() => editor.startEdit(item.id)}
              onDone={() => editor.stopEdit(item.id)}
              onToggleEnabled={() => editor.update(item.id, { enabled: !item.enabled })}
              onNameChange={(value) => editor.update(item.id, { name: value })}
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
            "mt-1.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-black/15 text-[13.5px] font-medium text-neutral-500 hover:border-black/25 hover:text-neutral-700 dark:border-white/15 dark:text-neutral-400 dark:hover:border-white/25 dark:hover:text-neutral-200",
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
