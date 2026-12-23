import { memo, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef } from "react";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { languageForPath, type Language } from "@/lib/highlight";
import { isImeKey } from "@/lib/ime";
import { toLf } from "@/lib/lineEndings";
import { useRepo } from "@/store/repo";
import { isFileViewDirty } from "@/store/fileViewState";
import { BOX, FileEditor, LINE_H } from "@/features/repo-files/file-workspace/FileEditor";
import { CodeTokens } from "@/components/ui/CodeTokens";
import { alignedDiffModel } from "./alignedDiffModel";

const BaselineLine = memo(function BaselineLine({
  line,
  index,
  removed,
  lang,
}: {
  line: string;
  index: number;
  removed: boolean;
  lang: Language;
}) {
  return (
    <div
      className={removed ? "bg-rose-500/15 pr-4" : "pr-4"}
      style={{ height: LINE_H, whiteSpace: "pre" }}
    >
      <span className="mr-3 inline-block w-12 select-none text-right text-neutral-400">{index + 1}</span>
      <CodeTokens content={line} lang={lang} />
    </div>
  );
});

export function InlineSplitDiffEditor() {
  const view = useRepo((state) => state.fileView);
  const draft = useDeferredValue(view?.edit?.draft ?? "");
  const base = useMemo(() => toLf(view?.baseline ?? ""), [view?.baseline]);
  const model = useMemo(() => alignedDiffModel(base, draft), [base, draft]);
  const pane = useRef<HTMLDivElement>(null);
  const offset = useRef({ top: 0, left: 0 });
  const sync = useCallback((top: number, left: number, syncX = true) => {
    const xChanged = left !== offset.current.left;
    offset.current = { top, left };
    if (!pane.current) return;
    const row = Math.floor(top / LINE_H);
    pane.current.scrollTop = (model?.anchors[row] ?? row) * LINE_H + top % LINE_H;
    if (syncX && xChanged) pane.current.scrollLeft = left;
  }, [model]);
  useLayoutEffect(() => {
    sync(offset.current.top, offset.current.left, false);
  }, [sync]);

  if (!view?.edit) return null;
  const lang = languageForPath(view.path);
  const repo = useRepo.getState();
  return (
    <div
      className="flex min-h-0 flex-1"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isImeKey(event) && !event.defaultPrevented) {
          event.preventDefault();
          repo.closeInlineDiffEdit();
        }
      }}
    >
      <div ref={pane} className="min-w-0 flex-1 overflow-auto border-r border-black/10 py-2 text-neutral-700 dark:border-white/10 dark:text-neutral-300" style={BOX}>
        {model ? (
          <VirtualLines lines={model.left} lineHeight={LINE_H} tabSize={BOX.tabSize}>
            {(index) => (
              <BaselineLine line={model.left[index] ?? ""} index={index} removed={model.removed.has(index)} lang={lang} />
            )}
          </VirtualLines>
        ) : <pre>{base}</pre>}
      </div>
      <FileEditor
        draft={view.edit.draft}
        dirty={isFileViewDirty(view)}
        saving={view.edit.saving}
        error={view.edit.error}
        lang={lang}
        baseline={null}
        alignment={model?.changes ?? null}
        onScroll={sync}
        onChange={repo.updateFileDraft}
        onSave={repo.saveFileEdit}
      />
    </div>
  );
}
