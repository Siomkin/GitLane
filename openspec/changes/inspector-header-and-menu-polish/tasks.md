# Tasks

## 1. Compact Responsive Inspector Header (Variant A)

- [ ] 1.1 Add `@container` (`[container-type:inline-size]`) to the `<aside>` container in `src/features/changes/RightPanel.tsx` and keep the single-row `48px` header layout (`gap-1.5 px-2.5` with `min-w-0 flex-1` on the left slot) so `CommitCheckoutBar` never overflows into `Details | Files`; verify visually and with `bun run test -- src/features/changes/RightPanel.test.tsx`.
- [ ] 1.2 Update `src/features/changes/CommitCheckoutBar.tsx` (and add a commit/checkout stroke glyph in `src/components/ui/icons.tsx` if not already present) to render the short SHA with a commit icon (dropping the verbose `"commit "` prefix while preserving stash display and click-to-copy feedback) and make the `Checkout` button show icon + tooltip/aria-label below `370px` (`hidden @[370px]:inline` on the label); update `src/features/changes/CommitCheckoutBar.test.tsx` and `src/features/changes/CommitInspector.test.tsx` and verify they pass with `bun run test -- src/features/changes/CommitCheckoutBar.test.tsx src/features/changes/CommitInspector.test.tsx`.

## 2. Flat-Surface + Left-Rail Context Menu Accordions (Variant B)

- [ ] 2.1 Update `MenuPanel` in `src/components/chrome/overlays/shared.tsx` to use inset panel padding (`p-1.5`) with rounded menu rows (`rounded-lg`), remove the mismatched `border-y bg-black/[0.025] dark:bg-white/[0.03]` child surface on expanded submenus, and render expanded children inside a flat indented vertical-rail container (`border-l-[1.5px]`, neutral rail for regular groups, rose rail for `tone: "danger"` groups); verify existing and added menu tests pass with `bun run test -- src/components/chrome/overlays/`.

## 3. Verification & Definition of Done

- [ ] 3.1 Run frontend verification gates (`bun check`, `bun run lint`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`) and confirm zero errors or ratchet regressions.
