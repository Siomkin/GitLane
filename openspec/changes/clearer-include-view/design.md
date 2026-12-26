# Design

## Context

`TriStateCheckbox` is the one shared stage/include checkbox. `IncludeReview` draws the gutter controls,
and `WorkingInspector` owns the view switch. No store or IPC command is involved. `IncludeReview.tsx`
(315 lines) and `WorkingInspector.tsx` are in the "look" band; the change adds only a few lines to each.

## Decisions

### D1. Change the shared checkbox, with no variant prop

Every caller is a staging control, so one look applies everywhere. The unticked outline is 45% black
(white in dark mode), which keeps it above 3:1 contrast against the panel. Staged is
`bg-[var(--accent)] text-white`, the pairing the Stage buttons already use. Mixed keeps the old tint.
The colour change is not animated: in the macOS test build the fade could stay on its first frame, which
left a staged box looking unstaged.

### D2. Keep the translation keys and change their values

The keys name the control, not its text, so only the values change. One key is added for the hint.

### D3. Reuse `TrashIcon` and the word "discard"

Discard all and Discard changes already use both. Internal names (`revertLineRange`) stay.

## Risks / Trade-offs

- Long lists show a column of outlines again → accepted: finding the control matters more.
- Solid boxes are stronger than the tint chosen earlier → the user picked this from a mockup.
