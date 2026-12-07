import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { DROP_TARGET_RING, focusRing } from "@/lib/ui";
import type { BranchSyncState } from "@/lib/api";
import { syncBadgeLabel, syncTitle } from "@/lib/branchSync";
import { useUi, MenuKind } from "@/store/ui";
import { useTruncatedTooltip } from "@/components/chrome/overlays";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { PinFilledIcon, PinIcon, TreeIcon } from "@/components/ui/icons";
import { pinKey, RowKind } from "@/components/navigation/branch-navigator/refs";
import { useBranchRefDrag } from "@/hooks/useBranchRefDrag";
import { useRevealNavigate } from "@/components/navigation/branch-navigator/useRowActions";
import { RowGlyph } from "./RowGlyph";

/** Indent per tree depth level, in px (matches `TreeGroupRow`). */
const INDENT = 16;
/** Cap visual indentation so deeply nested slash paths never crush the label. */
const MAX_INDENT_DEPTH = 6;
/** Minimum query length for `<mark>` highlighting (matches `HighlightMatch`). */
const MIN_HIGHLIGHT_LEN = 3;

/** Render a hoisted slashed ref with a visually dimmed prefix (`feature/`) and
 * emphasized leaf (`login`), while still highlighting queries that fall inside
 * the prefix, inside the leaf, or span across the `/` boundary. */
function HighlightedPrefixedLabel({
  prefix,
  leaf,
  query,
}: {
  prefix: string;
  leaf: string;
  query: string;
}) {
  const needle = query.trim().toLowerCase();
  if (needle.length < MIN_HIGHLIGHT_LEN) {
    return (
      <>
        <span className="text-neutral-400 dark:text-neutral-500">{prefix}</span>
        {leaf}
      </>
    );
  }
  const full = prefix + leaf;
  const hay = full.toLowerCase();
  const spans: { start: number; end: number; hit: boolean }[] = [];
  let cursor = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, cursor)) {
    if (i > cursor) spans.push({ start: cursor, end: i, hit: false });
    spans.push({ start: i, end: i + needle.length, hit: true });
    cursor = i + needle.length;
  }
  if (spans.length === 0) {
    return (
      <>
        <span className="text-neutral-400 dark:text-neutral-500">{prefix}</span>
        {leaf}
      </>
    );
  }
  if (cursor < full.length) spans.push({ start: cursor, end: full.length, hit: false });

  const split = prefix.length;
  const renderSlice = (lo: number, hi: number) =>
    spans.flatMap((span, i) => {
      const start = Math.max(span.start, lo);
      const end = Math.min(span.end, hi);
      if (start >= end) return [];
      const text = full.slice(start, end);
      return span.hit ? (
        <mark key={i} className="rounded-[2px] bg-[color:var(--accent)]/25 text-inherit">
          {text}
        </mark>
      ) : (
        <Fragment key={i}>{text}</Fragment>
      );
    });

  return (
    <>
      <span className="text-neutral-400 dark:text-neutral-500">{renderSlice(0, split)}</span>
      {renderSlice(split, full.length)}
    </>
  );
}

/** A branch / remote / tag row. Click jumps the graph to its tip and closes the
 * popup; checkout lives on the right-click context menu (single-click closes the
 * popup, so a double-click gesture here can't land reliably). Tags aren't drag
 * sources, but they do get a tag-specific right-click menu. Hovering swaps the
 * leading glyph for a pin toggle — pinned rows sort to the top of the section.
 *
 * Structure: a presentational wrapper holding two SIBLING controls — the row
 * itself (reveal + drag source/target + context menu) and the pin button
 * layered over the glyph slot. The pin used to sit inside the row, which nested
 * a real button inside `role="button"`; siblings keep each control's semantics
 * its own. The two are separate tab stops, as two independent actions should be. */
export function BranchRow({
  name,
  kind,
  oid,
  refOid,
  isCurrent = false,
  pinned = false,
  query = "",
  sync = null,
  worktree = null,
  depth = 0,
  displayName,
  dimmedPrefix,
}: {
  name: string;
  kind: RowKind;
  oid?: string;
  /** Exact object named by a tag ref; distinct from peeled commit `oid`. */
  refOid?: string;
  isCurrent?: boolean;
  /** Pinned to the top of its section (the hover pin toggle's state). */
  pinned?: boolean;
  /** Active search term — marks the matched substring in the name (3+ chars). */
  query?: string;
  sync?: BranchSyncState | null;
  /** Name of the worktree holding this branch (when not the open one). */
  worktree?: string | null;
  /** Tree nesting depth in Tree view mode (0 for root / flat / hoisted rows). */
  depth?: number;
  /** Displayed label (relative leaf in Tree mode); full `name` still backs actions. */
  displayName?: string;
  /** Visually dimmed slash prefix rendered before `displayName` on hoisted rows. */
  dimmedPrefix?: string;
}) {
  const { t } = useTranslation("navigation");
  const navigate = useRevealNavigate();
  const openMenu = useUi((s) => s.openMenu);
  const toggleNavPin = useUi((s) => s.toggleNavPin);
  const tip = useTruncatedTooltip(name);
  const visualDepth = Math.min(Math.max(0, depth), MAX_INDENT_DEPTH);
  const indentPx = visualDepth * INDENT;
  const shownName = displayName ?? name;
  const draggable = kind !== RowKind.Tag;
  const syncLabel = kind === RowKind.Local ? syncBadgeLabel(sync) : null;
  const { isDropTarget, dndProps } = useBranchRefDrag(
    name,
    draggable
      ? { draggable: true, kind, droppable: true }
      : { draggable: false },
  );

  return (
    // Presentational wrapper: it owns the row's shape, background and hover
    // state so the reveal control and the pin can be SIBLINGS rather than the
    // pin being nested inside an element with role="button" (which reads as a
    // button inside a button). It carries the hover background because the pin
    // is layered over the reveal control and is no longer its descendant, so
    // hovering the pin would otherwise drop the row's own :hover.
    <div
      className={cn(
        "group relative rounded-lg transition-opacity",
        isCurrent
          ? "bg-[var(--accent-soft)]"
          : "hover:bg-black/5 dark:hover:bg-white/5",
        isDropTarget && DROP_TARGET_RING,
      )}
    >
      {Array.from({ length: visualDepth }, (_, col) => (
        <span
          key={col}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-black/5 dark:bg-white/5"
          style={{ left: 14 + col * INDENT }}
        />
      ))}
      <div
        {...tip}
        {...dndProps}
        role="button"
        tabIndex={0}
        aria-label={
          isCurrent
            ? t(`navigator.branchRow.currentAriaLabel.${kind}`, { name })
            : t(`navigator.branchRow.revealAriaLabel.${kind}`, { name })
        }
        style={visualDepth > 0 ? { paddingLeft: 8 + indentPx } : undefined}
        className={cn(
          "flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px]",
          focusRing,
          isCurrent
            ? "font-medium text-[color:var(--accent)]"
            : kind === RowKind.Remote
              ? "text-neutral-500 dark:text-neutral-400"
              : "text-neutral-600 dark:text-neutral-300",
        )}
        onClick={() => navigate(oid)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigate(oid);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          // Tags get their own menu (checkout / branch / worktree / copy), with
          // both the peeled commit and exact tag-ref target captured.
          if (kind === RowKind.Tag) {
            if (oid) {
              openMenu({ kind: MenuKind.Tag, state: { x: e.clientX, y: e.clientY, name, sha: oid, refOid: refOid ?? oid } });
            }
            return;
          }
          openMenu({ kind: MenuKind.Context, state: { x: e.clientX, y: e.clientY, branch: name, isCurrent } });
        }}
      >
        {/* Fades out under the pin on hover (per the design), leaving the pin
            as the visible control in this slot. */}
        <span className="grid h-3.5 w-3.5 shrink-0 place-items-center transition-opacity group-hover:opacity-0">
          {worktree && !isCurrent ? (
            // A branch parked in a worktree gets the neutral worktree glyph in
            // place of the branch fork — the same icon as the Worktrees section,
            // so the two read as the same thing. The tooltip names which worktree.
            <span
              title={t("navigator.branchRow.checkedOutInWorktreeTitle", { worktree })}
              aria-label={t("navigator.branchRow.checkedOutInWorktreeAriaLabel", { worktree })}
              className="text-neutral-400"
            >
              <TreeIcon className="h-3.5 w-3.5" />
            </span>
          ) : (
            <RowGlyph kind={kind} current={isCurrent} />
          )}
        </span>
        <span data-truncate className="min-w-0 flex-1 truncate">
          {dimmedPrefix ? (
            <HighlightedPrefixedLabel prefix={dimmedPrefix} leaf={shownName} query={query} />
          ) : (
            <HighlightMatch text={shownName} query={query} />
          )}
        </span>
        {isCurrent && <span className="shrink-0 text-[10.5px] text-neutral-400">{t("navigator.branchRow.currentBadge")}</span>}
        {syncLabel && (
          <span
            title={syncTitle(sync)}
            className={cn(
              "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium",
              sync?.status === "ahead" || sync?.status === "behind"
                ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                : sync?.status === "diverged" || sync?.status === "staleUpstream"
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "bg-black/5 text-neutral-400 dark:bg-white/5",
            )}
          >
            {syncLabel}
          </span>
        )}
      </div>
      {/* Sibling of the reveal control, layered over the glyph slot it replaces
          on hover. Being outside the row means no nested interactive, and a
          drag starting here can't reach the row's drag handlers at all.
          `pointer-events-none` until hover/focus keeps the invisible pin from
          swallowing clicks aimed at the glyph where hover never fires. */}
      <button
        type="button"
        draggable={false}
        title={pinned ? t("navigator.branchRow.unpinTitle") : t("navigator.branchRow.pinTitle")}
        aria-label={
          pinned
            ? t("navigator.branchRow.unpinAriaLabel", { name })
            : t("navigator.branchRow.pinAriaLabel", { name })
        }
        aria-pressed={pinned}
        style={{ left: 8 + indentPx }}
        className={cn(
          "absolute top-1/2 grid h-3.5 w-3.5 -translate-y-1/2 place-items-center rounded",
          "pointer-events-none opacity-0 transition-opacity",
          "focus-visible:pointer-events-auto focus-visible:opacity-100",
          "group-hover:pointer-events-auto group-hover:opacity-100",
          pinned ? "text-[color:var(--accent)]" : "text-neutral-400 hover:text-[color:var(--accent)]",
        )}
        onClick={() => toggleNavPin(pinKey(kind, name))}
      >
        {pinned ? <PinFilledIcon className="h-3.5 w-3.5" /> : <PinIcon className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
