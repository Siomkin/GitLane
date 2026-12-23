import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { ColumnsIcon } from "@/components/ui/icons";
import { GraphColumnsChecklist } from "./GraphColumnsChecklist";

/** Toolbar trigger button + anchored popover for customizing commit-history
 * columns. Renders no custom-state dot or badge: column visibility is a normal
 * user preference rather than an active filter. */
export function GraphColumnsPopover({
  open,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const { t } = useTranslation("graph");

  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        title={t("searchBar.columnsButton")}
        aria-label={t("searchBar.columnsButton")}
        className={cn(
          "grid h-7 w-7 place-items-center rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/5",
          "data-popup-open:bg-[var(--accent-soft)] data-popup-open:text-[color:var(--accent)]",
          focusRing,
        )}
      >
        <ColumnsIcon className="h-4 w-4" />
      </MenuTrigger>
      <MenuContent>
        <GraphColumnsChecklist variant="popover" />
      </MenuContent>
    </Menu>
  );
}
