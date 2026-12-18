# Proposal

## Why

At narrow right-panel widths (~280–340px), the commit inspector header overflows so `commit <sha>` and the `Checkout` button collide directly behind the `Details | Files` segmented toggle. Separately, expanded inline accordion submenus in context menus (e.g., `Copy`, `Reset <branch> to here`) render a darker hovered trigger row above a lighter edge-to-edge child box with a bottom hairline that leaves an awkward white/dark gap before the menu's rounded bottom edge.

## What Changes

- **Compact responsive inspector header (Variant A):**
  - Replace the verbose `commit <sha>` text prefix in the commit identity pill with a commit glyph + short SHA (`4519048`), keeping click-to-copy and stash label behavior intact.
  - Make the `Checkout` button container-query responsive (`@container`): below `370px` panel width it renders as an icon-only button with an accessible label and tooltip; at `≥ 370px` it shows the full `Checkout` label.
  - Ensure the single-row `48px` header never overlaps `Details | Files` down to the panel's `280px` minimum width.
- **Flat-surface + left-rail context menu accordions (Variant B):**
  - Give `MenuPanel` uniform inset padding (`p-1.5`) with rounded menu items (`rounded-lg`) so hover states sit cleanly inside the menu card in both light and dark themes.
  - Remove the mismatched edge-to-edge child background wash (`bg-black/[0.025]` / `border-y`) from expanded accordion submenus so the menu surface stays consistent from top to bottom.
  - Indent expanded submenu children under a crisp `1.5px` vertical rail aligned with the parent icon column (neutral rail for normal groups, rose rail for `tone: "danger"` groups).

## Capabilities

### New Capabilities

- `changes/inspector-panel`: Right-hand inspector panel header layout and responsive commit-identity / checkout controls across narrow and wide widths.

### Modified Capabilities

- `chrome/overlays`: Add uniform surface and vertical-rail presentation requirements for expandable inline submenus in context menus.

## Non-goals

- Collapsing the right panel into a slim utility rail (tracked separately in the `collapsible-right-panel-rail` backlog change).
- Converting inline accordion submenus into cascading side flyouts.
- Changing any git checkout, copy, or reset semantics, shortcuts, or IPC commands.
- Changing the `CommitInspector` body, `WorkingInspector`, or `FilesPanel` internals.

## Impact

- **Jira key:** None.
- **Process touched:** Frontend only (`GitLane/src/`). No Rust, IPC, or Tauri plugin changes.
- **Secrets / auth / IPC risk:** None. No credentials, tokens, or Tauri commands are touched.
- **Existing modules to follow:**
  - `src/features/changes/RightPanel.tsx` and `src/features/changes/CommitCheckoutBar.tsx` (header container and commit identity/checkout controls)
  - `src/components/chrome/overlays/shared.tsx` (`MenuPanel` and accordion submenu rendering)
  - `src/components/ui/icons.tsx` (monochrome stroke icons)
