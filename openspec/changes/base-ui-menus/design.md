# Design

## Context

See proposal.md for motivation. Facts that shape the approach:

- **Context menus have no trigger element.** One exclusive slot in `useUi` (`src/store/ui/menus.ts`) stores the kind, the state and the click's `x`/`y`. `closeOverlays` clears that slot.
- **Callers close the menu themselves.** Most item handlers call `close()` first; some open a prompt that replaces the menu.
- **Submenus are inline accordions**, required by `chrome/overlays`.
- **Theme scope is `.gp-root`.** Anything portaled to `document.body` loses dark mode and the accent color. `popover.tsx` already handles this.
- **Four parties listen for Escape:** `useDismiss` and `useFixedPopover` on `document` in the capture phase, `useEscapeOwner` (dialogs) and `useWorkspaceEscape` on `window` in the bubble phase.
- **`ModalFrame`'s focus trap** pulls Tab back into the dialog unless a popover was registered with `registerFocusTrapPopover`.
- **CSP** forbids injected `<style>` elements but allows style attributes. In the installed Base UI, only `CSPProvider.mjs` matched a search for `<style`, so Menu and Popover should need no CSP change.

No engine, IPC layer, Zustand store or graph layout is involved.

## Goals / Non-Goals

**Goals:** one menu primitive and one popover primitive; unchanged call sites for `MenuPanel`; net deletion of code; each surface migrated and shippable on its own.

**Non-Goals:** a general menu-building API, flyout submenus, or replacing the dialog frame.

## Decisions

### 1. A thin `ui/menu.tsx`, mirroring `ui/popover.tsx`

It exports only the parts used: root, trigger, content, item, checkbox item, radio group and item, group label, separator. Content portals into `.gp-root`, sets the shared panel surface, and applies an 8 px collision margin and the available height as its maximum.

The wrapper root also closes the menu on window blur, because Base UI does not appear to and the current menus do. The popover root gets the same behavior so migrated popovers keep it. The two existing popovers gain it too, which the spec requires.

*Alternative:* use Base UI directly in each surface. Rejected: container, blur and surface styling would be repeated about ten times.

### 2. Context menus use `Menu.Root` with a point anchor, not `ContextMenu`

`MenuPanel` renders a controlled, always-open `Menu.Root` with a virtual anchor of zero size at the stored `x`/`y`, side `bottom`, align `start`. `onOpenChange(false)` calls `onClose`.

*Alternative:* `ContextMenu.Root` with a trigger area. Rejected: it owns the right-click gesture, while here the store does, and some menus open from a drag-and-drop drop.

### 3. Items do not auto-close

`MenuPanel` items set `closeOnClick={false}`, because handlers already decide when to close. Auto-closing would call `closeOverlays` a second time, after a handler has opened its next surface. Button-triggered menus use the default auto-close, except items that must stay open: column toggles, "delete branch after merge", "copy install command" and pull request checkout while it runs.

### 4. Submenus stay inline

An expander is a normal item with `closeOnClick={false}` and `aria-expanded`. Its children are items rendered after it, so they join the arrow-key order. The single-open rule and the rail styling stay as they are.

*Alternative:* `Menu.SubmenuRoot`. Rejected: it is a flyout and contradicts the existing spec.

### 5. Menu or popover is decided by content

| Surface | Becomes | Why |
|---|---|---|
| `MenuPanel` and its context menus, `ActionMenu` | Menu | one action per row |
| Graph columns (button and right-click) | Menu with checkbox items | toggles, plus a reset item |
| Appearance, conflict view | Menu with a radio group | one choice |
| Commit split button, agent row "…", PR "…" | Menu | one action per row |
| PR merge | Menu with one checkbox item | actions plus one toggle |
| Agent picker | Popover | each row has two controls and an expanding list |
| Identity chip, merge history, provider indicator, commit identity, avatar seed, graph color, planned picker, toolbar overflow | Popover | mixed or free-form content |

`GraphColumnsChecklist` is shared by both column surfaces, so they move together.

### 6. The dialog focus trap yields to our popups

`useFocusTrap` ignores Tab while focus is inside an element carrying our popup `data-slot` values, leaving Base UI to manage focus there. This replaces the companion registry. Popups used inside dialogs pass a `positionerClassName` above the dialog layer (`z-[80]`).

*Alternative:* portal into the dialog panel. Rejected: panels clip overflow and are animated with transforms.

### 7. Escape needs no new coordination

Base UI handles Escape on `document` and stops propagation, and the dialog and workspace handlers listen later, on `window`. The topmost surface therefore wins. `RefOverflowPopover` already keeps itself open while a context menu is active; that guard stays.

### 8. Disabled items use `aria-disabled`

Base UI keeps disabled items focusable, which is what lets a reason be read. Tests asserting the native `disabled` attribute on menu items (`toBeDisabled`) change to `aria-disabled`. That is an intended behavior change, not a test workaround.

### File sizes

`shared.tsx` is 321 lines and shrinks. `AgentActionControl.tsx` is also 321 lines and should not grow; if it does, split out the row component. No other touched file is near the 400-line ceiling.

## Risks / Trade-offs

- [The click that dismisses a menu reaches the row below] → keep the menu modal so its internal backdrop absorbs it; covered by a test and a manual check.
- [Closing restores focus after a dialog has already taken it] → test the prompt and confirm paths; use `finalFocus` to skip restoration when the action opened another surface.
- [Right-clicking a second row behaves differently on WebKitGTK or WebView2] → manual check on each platform before the old code is deleted.
- [happy-dom has no layout, so placement cannot be unit-tested] → positioning goes on the manual list; tests cover roles, keys and dismissal.
- [Many tests change selectors] → migrate surface by surface and keep each suite green before moving on.
- [Bundle size grows] → compare `bun run build` output before and after, and record it.

## Migration Plan

Old and new code coexist until the final group, which deletes the old helpers only once nothing imports them. Any single surface can be reverted on its own before that.
