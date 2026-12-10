import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { StashEntry } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi, MenuKind } from "@/store/ui";
import { useTruncatedTooltip } from "@/components/chrome/overlays";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { EditIcon, StashIcon } from "@/components/ui/icons";
import { StashRenameField } from "@/components/navigation/StashRenameField";
import { useRevealStashNavigate } from "@/components/navigation/branch-navigator/useRowActions";

const ROW_CLASS =
  "group flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] text-neutral-600 transition-opacity hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5";

/** A stash row — click jumps to its graph row; right-click for apply/pop/drop. */
export function StashRow({
  stash,
  query = "",
}: {
  stash: StashEntry;
  query?: string;
}) {
  const { t } = useTranslation("navigation");
  const navigate = useRevealStashNavigate();
  const openMenu = useUi((s) => s.openMenu);
  const isRenaming = useUi(
    (s) => s.renamingStash?.oid === stash.oid && s.renamingStash.surface === "navigator",
  );
  const startStashRename = useUi((s) => s.startStashRename);
  const endStashRename = useUi((s) => s.endStashRename);
  const showToast = useUi((s) => s.showToast);
  const renameStash = useRepo((s) => s.renameStash);
  const tip = useTruncatedTooltip(stash.message);

  const saveRename = async (name: string) => {
    try {
      await renameStash(stash.oid, name);
    } catch (e) {
      showToast(e, "error");
    } finally {
      endStashRename();
    }
  };

  return (
    <div
      {...tip}
      role="button"
      tabIndex={0}
      aria-label={t("navigator.stashRow.revealAriaLabel", { message: stash.message })}
      className={cn(ROW_CLASS, focusRing)}
      onClick={() => {
        if (!isRenaming) navigate(stash.oid);
      }}
      onKeyDown={(e) => {
        if (isRenaming) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          navigate(stash.oid);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({
          kind: MenuKind.Stash,
          state: { x: e.clientX, y: e.clientY, oid: stash.oid, message: stash.message, surface: "navigator" },
        });
      }}
    >
      <StashIcon className="h-3.5 w-3.5 shrink-0 text-amber-500" />
      {isRenaming ? (
        <StashRenameField
          message={stash.message}
          onSave={saveRename}
          onCancel={endStashRename}
        />
      ) : (
        <>
          <span data-truncate className="min-w-0 flex-1 truncate">
            <HighlightMatch text={stash.message} query={query} />
          </span>
          <button
            type="button"
            aria-label={t("navigator.stashRow.renameAriaLabel")}
            onClick={(e) => {
              e.stopPropagation();
              startStashRename(stash.oid, "navigator");
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded text-neutral-400 opacity-0 transition-opacity hover:bg-black/5 hover:text-neutral-700 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            <EditIcon className="h-3.5 w-3.5" />
          </button>
          <span className="shrink-0 font-mono text-[10px] text-neutral-400">{`{${stash.index}}`}</span>
        </>
      )}
    </div>
  );
}
