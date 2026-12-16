import { useEffect, useEffectEvent } from "react";
import {
  canHandleDifferenceShortcut,
  matchDifferenceNavDirection,
} from "./differenceShortcut";

/** Listen for the contextual `DifferenceNav` shortcut (Alt+↑ / Alt+↓) while
 * `enabled`, standing down for text fields, the terminal, and modal overlays. */
export function useDifferenceNavShortcut(
  onStep: (direction: 1 | -1) => void,
  enabled: boolean,
): void {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!canHandleDifferenceShortcut(event)) return;
    const direction = matchDifferenceNavDirection(event);
    if (direction == null) return;
    event.preventDefault();
    onStep(direction);
  });

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
