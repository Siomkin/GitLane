import type { MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useTruncatedTooltip } from "@/components/chrome/overlays";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { ChevronRightIcon, FolderIcon } from "@/components/ui/icons";
import { IndentGuides, treeIndentPx } from "./treeIndent";

/** A collapsible prefix folder row inside the branch/remote/tag tree.
 * Height is fixed at 30px (`h-[30px]`) to match `HEIGHTS[NavItemKind.Group]`
 * in `navItems.ts` so virtualizer offsets stay exact. */
export function TreeGroupRow({
  label,
  count,
  depth,
  expanded,
  query = "",
  onToggle,
  onContextMenu,
}: {
  label: string;
  count: number;
  depth: number;
  expanded: boolean;
  query?: string;
  onToggle: () => void;
  onContextMenu?: MouseEventHandler;
}) {
  const { t } = useTranslation("navigation");
  const tip = useTruncatedTooltip(label);

  return (
    <button
      {...tip}
      type="button"
      aria-expanded={expanded}
      aria-label={
        expanded
          ? t("navigator.treeGroup.collapseAriaLabel", { label, count })
          : t("navigator.treeGroup.expandAriaLabel", { label, count })
      }
      onClick={onToggle}
      onContextMenu={onContextMenu}
      style={{ paddingLeft: 8 + treeIndentPx(depth) }}
      className={cn(
        "relative flex h-[30px] w-full cursor-pointer items-center gap-1.5 rounded-lg pr-2 text-left text-[12.5px] font-medium",
        "text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/5",
        focusRing,
      )}
    >
      <IndentGuides depth={depth} />
      <ChevronRightIcon
        className={cn(
          "h-3 w-3 shrink-0 text-neutral-400 transition-transform",
          expanded && "rotate-90",
        )}
      />
      <FolderIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
      <span data-truncate className="min-w-0 flex-1 truncate">
        <HighlightMatch text={label} query={query} />
      </span>
      <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">{count}</span>
    </button>
  );
}
