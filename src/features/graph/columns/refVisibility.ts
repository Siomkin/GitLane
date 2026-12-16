/** Default badge slot cap inline beside the commit summary (3 slots: up to 3 pills, or 2 + `+N`). */
export const DEFAULT_INLINE_MAX_VISIBLE = 3;

/** Tighter badge slot cap inline when the Commit message column is narrow (< 320px). */
export const NARROW_INLINE_MAX_VISIBLE = 2;

/** Default badge slot cap inside the dedicated Branch / Tag column (2 slots: up to 2 pills, or 1 + `+N`). */
export const DEFAULT_COLUMN_MAX_VISIBLE = 2;

const NARROW_COLUMN_MAX_PX = 180;
const WIDE_COLUMN_MIN_PX = 280;
const NARROW_INLINE_MAX_PX = 320;

/** Width-aware badge cap for the dedicated Branch / Tag column. */
export function columnMaxVisibleForWidth(widthPx: number): number {
  if (widthPx < NARROW_COLUMN_MAX_PX) return 1;
  if (widthPx >= WIDE_COLUMN_MIN_PX) return DEFAULT_INLINE_MAX_VISIBLE;
  return DEFAULT_COLUMN_MAX_VISIBLE;
}

/** Width-aware badge cap for inline refs inside the Commit message cell.
 * Tightens to {@link NARROW_INLINE_MAX_VISIBLE} (1 priority pill + `+N`) below 320px so narrow
 * cells (~240px min) avoid squeezing multiple combined pills; defaults to
 * {@link DEFAULT_INLINE_MAX_VISIBLE} when width is unknown or `>= 320px`. */
export function inlineMaxVisibleForWidth(widthPx?: number): number {
  if (widthPx !== undefined && widthPx < NARROW_INLINE_MAX_PX) return NARROW_INLINE_MAX_VISIBLE;
  return DEFAULT_INLINE_MAX_VISIBLE;
}
