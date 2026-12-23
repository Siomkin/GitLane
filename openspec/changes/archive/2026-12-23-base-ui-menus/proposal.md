# Proposal: Move menus and popovers to Base UI

## Why

GitLane has nine hand-written panels declared as `role="menu"` and none of them supports arrow keys, so keyboard and screen-reader users get a menu that does not behave like one. Each surface also carries its own positioning, dismissal and focus code, while `@base-ui/react` is already installed and used for only two popovers.

## What Changes

- Add one shared menu primitive, `src/components/ui/menu.tsx`, wrapping `@base-ui/react/menu` the way `src/components/ui/popover.tsx` already wraps the popover.
- Rebuild `MenuPanel` (`src/components/chrome/overlays/shared.tsx`) on it. Its props and `MenuItem` data stay the same, so the context menus that use it need no rewrite.
- Move the drag-and-drop `ActionMenu` and the graph columns context menu to the same primitive.
- Move the button-triggered menus: appearance, conflict view, agent row "…", commit split button, graph columns, pull request "…" and merge.
- Move panels that are not menus to the existing `Popover`: agent picker, identity chip, merge history, provider indicator, commit identity, avatar seed, graph color, planned picker and toolbar overflow.
- Delete the code this replaces: `useFixedPopover`, `useFittedMenuPosition`, `Backdrop`, `useDismiss`, and the companion-popover registry in `useFocusTrap`.
- Keyboard behavior gained in every menu: arrow keys, Home/End, type-ahead, and focus returning to where it was.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chrome/overlays`: adds requirements for keyboard operation of menus, unavailable menu items, keyboard use of inline submenus, dismissal and focus return, and popovers opened inside dialogs. Existing requirements are unchanged.

## Non-goals

- Dialogs. `ModalFrame`, its Escape order and its focus trap stay hand-written.
- Comboboxes (`SearchableSelect`, `SuggestInput`), toasts, tooltips, hover cards and the branch navigator overlay.
- Flyout submenus. Submenus stay inline, as `chrome/overlays` requires.
- Any change to menu contents, order, wording or visual design.
- The appearance menu's option count. `chrome/overlays` says it lists three options with the current one marked, while the code and its test list only the other two. This change keeps today's behavior and does not settle that mismatch.
- New dependencies.

## Impact

- **GitHub issue:** none.
- **Process touched:** frontend only. No Rust, IPC, store shape, capability or CSP change.
- **Secrets/auth:** none. Commit identity and provider panels change container only.
- **Code:** `src/components/ui/`, `src/components/chrome/`, `src/features/{agents,changes,conflicts,graph,pull-requests}/`, `src/hooks/{useDismiss,useFocusTrap}.ts`, and their tests.
- **Pattern to copy:** `src/components/ui/popover.tsx`, and `RefOverflowPopover.tsx` for guarding dismissal.
- **Dependency:** `@base-ui/react`, already installed (MIT).
