// The open file's toolbar: which file, how far along it is, and the actions
// that apply to the whole file.

import { useTranslation } from "react-i18next";
import { FileIcon } from "@/components/ui/FileIcon";
import { Select } from "@/components/ui/Select";
import { ChevronDownIcon, MergeIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import { focusRing } from "@/lib/ui";
import type { OperationFile } from "@/store/repo";
import type { EditorMode } from "./useConflictResolver";

const BUTTON = cn(
  "flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-40",
  focusRing,
);
const TEXT_BUTTON = cn(BUTTON, "px-2.5");
const NEUTRAL =
  "border-black/10 text-neutral-600 enabled:hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:enabled:hover:bg-white/5";
const OURS =
  "border-[color:var(--accent)]/40 text-[color:var(--accent)] enabled:hover:bg-[var(--accent-soft)]";
const THEIRS =
  "border-[color:var(--theirs)]/40 text-[color:var(--theirs)] enabled:hover:bg-[var(--theirs-soft)]";

/** What the three-way view adds to the toolbar. */
export interface ThreeWayTools {
  pending: number;
  /** Conflicts still without a decision. */
  unresolved: number;
  /** The focused conflict, 1-based, and how many there are. */
  current: number;
  total: number;
  baseOpen: boolean;
  onApplyPending: () => void;
  onTakeAll: (side: "ours" | "theirs") => void;
  onToggleBase: () => void;
  onGo: (delta: 1 | -1) => void;
}

const Tools = ({ tools }: { tools: ThreeWayTools }) => {
  const { t } = useTranslation("conflicts");
  const { pending, unresolved, current, total, baseOpen, onApplyPending, onTakeAll, onToggleBase, onGo } = tools;
  return (
    <>
      {pending > 0 && (
        <button
          type="button"
          onClick={onApplyPending}
          className={cn(TEXT_BUTTON, "border-[color:var(--accent)]/40 bg-[var(--accent-soft)] text-[color:var(--accent)] hover:brightness-95")}
        >
          <MergeIcon className="h-3.5 w-3.5" />
          {t("editor.tools.applyNonConflicting", { count: pending })}
        </button>
      )}
      <button
        type="button"
        disabled={unresolved + pending === 0}
        title={t("editor.tools.allLeftTitle")}
        onClick={() => onTakeAll("ours")}
        className={cn(TEXT_BUTTON, OURS)}
      >
        {t("editor.tools.allLeft")} »
      </button>
      <button
        type="button"
        disabled={unresolved + pending === 0}
        title={t("editor.tools.allRightTitle")}
        onClick={() => onTakeAll("theirs")}
        className={cn(TEXT_BUTTON, THEIRS)}
      >
        « {t("editor.tools.allRight")}
      </button>
      <button
        type="button"
        aria-pressed={baseOpen}
        title={t("editor.tools.baseTitle")}
        onClick={onToggleBase}
        className={cn(TEXT_BUTTON, baseOpen ? "border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-sky-300" : NEUTRAL)}
      >
        {t("editor.tools.base")}
      </button>
      {total > 0 && (
        <div className="flex shrink-0 items-center gap-1">
          <span aria-live="polite" className="px-1 text-[12px] tabular-nums text-neutral-500 dark:text-neutral-400">
            <span className="sr-only">{t("editor.tools.conflictCounter", { current, total })}</span>
            <span aria-hidden>
              {current} / {total}
            </span>
          </span>
          {([-1, 1] as const).map((delta) => (
            <button
              key={delta}
              type="button"
              onClick={() => onGo(delta)}
              disabled={delta < 0 ? current <= 1 : current >= total}
              aria-label={t(delta < 0 ? "editor.tools.previousConflict" : "editor.tools.nextConflict")}
              title={t(delta < 0 ? "editor.tools.previousConflict" : "editor.tools.nextConflict")}
              className={cn(BUTTON, NEUTRAL, "w-7")}
            >
              <ChevronDownIcon className={cn("h-3.5 w-3.5", delta < 0 && "rotate-180")} />
            </button>
          ))}
        </div>
      )}
    </>
  );
};

/** Stands in for the file list while it is collapsed. */
const FileSwitcher = ({
  files,
  path,
  onSelect,
}: {
  files: OperationFile[];
  path: string;
  onSelect: (path: string) => void;
}) => {
  const { t } = useTranslation("conflicts");
  const left = files.filter((f) => !f.resolved).length;
  return (
    <>
      <Select
        aria-label={t("editor.fileSwitcher")}
        value={path}
        onChange={(e) => onSelect(e.target.value)}
        wrapperClassName="min-w-0"
        className={cn(
          "h-7 w-full max-w-72 truncate rounded-md border border-black/10 bg-transparent pl-2.5 text-[12.5px] font-semibold text-neutral-800 dark:border-white/10 dark:text-neutral-100",
          focusRing,
        )}
      >
        {files.map((f) => (
          <option key={f.path} value={f.path} className="dark:bg-neutral-800">
            {f.resolved ? "✓ " : ""}
            {basename(f.path)} — {dirname(f.path) || "/"}
          </option>
        ))}
      </Select>
      <span className="shrink-0 rounded-full bg-amber-400/20 px-2 text-[11px] font-semibold leading-5 text-amber-700 dark:text-amber-300">
        {t("editor.filesLeft", { count: left })}
      </span>
    </>
  );
};

export const ConflictEditorHeader = ({
  file,
  files,
  status,
  mode,
  onMode,
  tools,
  listCollapsed,
  onToggleList,
  onSelectFile,
}: {
  file: OperationFile;
  files: OperationFile[];
  status: { label: string; className: string };
  /** Null when the file has no line editor to switch. */
  mode: EditorMode | null;
  onMode: (mode: EditorMode) => void;
  tools: ThreeWayTools | null;
  listCollapsed: boolean;
  onToggleList: () => void;
  onSelectFile: (path: string) => void;
}) => {
  const { t } = useTranslation("conflicts");
  const listLabel = listCollapsed ? t("editor.showList") : t("editor.hideList");
  const ListIcon = listCollapsed ? PanelRightOpenIcon : PanelRightCloseIcon;
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-black/5 px-4 py-2 dark:border-white/5">
      <span className="text-[color:var(--accent)]">
        <FileIcon path={file.path} size={18} />
      </span>
      {listCollapsed ? (
        <FileSwitcher files={files} path={file.path} onSelect={onSelectFile} />
      ) : (
        <>
          <span className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">{basename(file.path)}</span>
          <span className="min-w-0 truncate text-[12px] text-neutral-400">{dirname(file.path)}</span>
        </>
      )}
      <span className={cn("grid h-5 shrink-0 place-items-center rounded px-1.5 text-[10px] font-semibold", status.className)}>
        {status.label}
      </span>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {tools && <Tools tools={tools} />}
        {mode && (
          <div className="flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]">
            {(["three-way", "inline"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                onClick={() => onMode(option)}
                className={cn(
                  "h-6 rounded-md px-2.5",
                  focusRing,
                  mode === option
                    ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                    : "text-neutral-500 dark:text-neutral-400",
                )}
              >
                {t(option === "inline" ? "editor.mode.inline" : "editor.mode.threeWay")}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={onToggleList}
          aria-label={listLabel}
          title={listLabel}
          className={cn(BUTTON, NEUTRAL, "w-7")}
        >
          <ListIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
