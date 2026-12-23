import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Menu, MenuContent } from "./menu";

/** A menu opened at a point (a right-click or a drop) instead of from a
 * trigger. Mounted means open: the caller renders it from the store's menu slot
 * and `onClose` clears that slot. */
export function PointMenu({
  x,
  y,
  onClose,
  className,
  style,
  children,
}: {
  x: number;
  y: number;
  onClose: () => void;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const anchor = useMemo(
    () => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) }),
    [x, y],
  );
  const [returnTo] = useState(() => document.activeElement);

  return (
    <Menu open onOpenChange={(open) => !open && onClose()}>
      <MenuContent
        anchor={anchor}
        align="start"
        sideOffset={0}
        // Slide along the edges rather than flip, as far as needed.
        collisionAvoidance={{ side: "shift", align: "shift" }}
        sticky
        // The menu unmounts in the commit that may mount a dialog, so Base UI's
        // own focus return would take focus back from it. Return it only when
        // nothing else has claimed it.
        finalFocus={() => {
          queueMicrotask(() => {
            if (document.activeElement === document.body && returnTo instanceof HTMLElement) {
              returnTo.focus({ preventScroll: true });
            }
          });
          return false;
        }}
        className={className}
        style={{ ...style, maxHeight: "calc(100dvh - 16px)" }}
      >
        {children}
      </MenuContent>
    </Menu>
  );
}
