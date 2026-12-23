import { graphColumnsMenuOf, useUi } from "@/store/ui";
import { PointMenu } from "@/components/ui/PointMenu";
import { GraphColumnsChecklist } from "@/features/graph/columns/GraphColumnsChecklist";

/** Right-click context menu on the commit-history header bar / column header.
 * Stays open as the user toggles multiple columns. */
export function GraphColumnsContextMenu() {
  const menu = useUi(graphColumnsMenuOf);
  const close = useUi((s) => s.closeOverlays);
  if (!menu) return null;

  return (
    <PointMenu x={menu.x} y={menu.y} onClose={close}>
      <GraphColumnsChecklist variant="menu" />
    </PointMenu>
  );
}
