# Design

## Context

See `proposal.md` for motivation. Both changes are frontend-only UI polish inside existing React/Tailwind components:

- Right-panel header: `src/features/changes/RightPanel.tsx` (101 lines) + `src/features/changes/CommitCheckoutBar.tsx` (66 lines). Currently `RightPanel` renders `<CommitCheckoutBar />` in a `flex-1` slot next to the `Details | Files` toggle; the SHA pill lacks `min-w-0` and carries a verbose `"commit "` prefix while `Checkout` is `shrink-0`, causing overlap at `280–340px`.
- Context menu: `src/components/chrome/overlays/shared.tsx` (317 lines, in the 201–400 look band). `MenuPanel` currently uses `py-1.5` edge-to-edge rows and renders expanded accordions in `<div className="border-y border-black/5 bg-black/[0.025] dark:border-white/5 dark:bg-white/[0.03]">`, which clashes with the hovered trigger row and leaves an uneven bottom strip when the last item is expanded.

No Rust, IPC, store, or dependency changes are needed.

## Goals / Non-Goals

**Goals:**
- Keep the `RightPanel` header at a single `48px` row (aligned with the graph toolbar) with zero collision down to `280px` width.
- Adapt `Checkout` cleanly via CSS container queries (`@container`) without JS resize observers or layout flicker.
- Unify `MenuPanel` surfaces in both light and dark themes using inset rounded rows and a clean vertical rail for expanded submenus.

**Non-Goals:**
- Adding collapse/expand state or a collapsed rail to `RightPanel` (handled in `collapsible-right-panel-rail`).
- Adding new Zustand state or Tauri commands.
- Splitting `shared.tsx` unless edits push it toward the 400-line ceiling (current edits are roughly line-neutral at ~315 lines).

## Decisions

### 1. Engine & State
- **Engine:** None (frontend presentation only; existing `checkoutDetached` write action and menu callbacks remain untouched).
- **Zustand store:** None.

### 2. Container-Query Responsive `Checkout` Button (Variant A)
- Add `@container` (`[container-type:inline-size]`) to the `<aside>` in `RightPanel.tsx`.
- In `CommitCheckoutBar.tsx`:
  - Replace the `"commit "` text prefix with a compact `12px` commit stroke icon (`CommitIcon` in `src/components/ui/icons.tsx`, or reuse an existing commit glyph if present) + `selectedShortLabel`, keeping `min-w-0` and `truncate` on the pill.
  - Render `Checkout` with a `14px` checkout icon + `<span className="hidden @[370px]:inline">{t("checkoutBar.checkout")}</span>`, plus `title` and `aria-label` so the accessible name and tooltip remain `"Checkout"` when icon-only.
- **Alternative considered:** Two-tier header (36px sub-bar) or JS `ResizeObserver`. Rejected because single-row `48px` preserves vertical space and `@container` is pure CSS with zero hydration/resize jitter.

### 3. Flat-Surface + Left-Rail Context Menu Accordions (Variant B)
- Change `MenuPanel`'s outer container padding from `py-1.5` to `p-1.5` (`6px` all around) and give leaf/expander buttons `rounded-lg` with `px-2.5`.
- Keep group separators inset (`my-1 mx-1.5`).
- Replace the expanded submenu wrapper's `border-y bg-black/[0.025] dark:bg-white/[0.03]` with a flat indented container:
  - `ml-4 mt-0.5 mb-1 border-l-[1.5px] pl-2.5`
  - Neutral border: `border-black/10 dark:border-white/12`
  - Danger (`tone: "danger"`) border: `border-rose-500/35 dark:border-rose-400/35`
- Remove the `pl-9` double-indent on nested rows since the rail container now owns the indentation; nested rows use `px-2` with `rounded-lg`.
- **Alternative considered:** Shaded inset card wrapping trigger + children (Variant A) or cascading side flyout (Variant C). Variant B was chosen for a calmer, flatter macOS-native surface with zero background shifts.

### 4. Size-Ceiling Check
- `RightPanel.tsx` (101 lines) and `CommitCheckoutBar.tsx` (66 lines) are well below 200 lines.
- `shared.tsx` (317 lines) stays in the 201–400 band without growing; verify with `bun run sizes`.

## Risks / Trade-offs

- **Existing tests asserting `"commit <sha>"` text** → Update `CommitCheckoutBar.test.tsx` / `CommitInspector.test.tsx` / `RightPanel.test.tsx` (and check `i18n` usage of `checkoutBar.commitPrefix` so no unused key warnings appear).
- **Menu width calculation (`useFittedMenuPosition`)** → Inset `p-1.5` and `rounded-lg` preserve natural width and height measurement; verify existing `actionMenu.test.tsx` and `contextMenus.test.tsx` still pass without regressions.
