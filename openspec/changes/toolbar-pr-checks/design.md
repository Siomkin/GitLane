# Design

## Context

`usePulls` already loads and caches checks per pull request, and `checkSummary` turns them into one status.

## Decisions

**1. The indicator owns its own refresh.** `PrChecksIndicator` is mounted only while the current branch has an open
pull request, so its timer stops with it. *Alternative:* add checks to the pull request list request. Rejected: the
list leaves them out on purpose because they are its slowest field.

**2. A separate button beside the number.** The number keeps opening the pull request; the dot opens the counts.

**3. Skipped does not lower passed.** CI skips jobs a change does not need. A pull request with only skipped checks
stays grey, because nothing passed.

**4. Without a result the dot stays, in grey.** Its popover gives the reason, such as the provider's own error when
the token cannot read checks. An empty list reads "No checks to show", because forges whose checks GitLane does not
read also return one. *Alternative:* a `checks` capability in every forge adapter. Rejected for one line of copy.

**5. One status icon for the toolbar and the PR page.** Both draw `CheckIcon`, and a running check fades with
the existing pulse animation. It stands still when the system asks for reduced motion. *Alternatives:* a spinner,
ripple or orbiting arc. Rejected: too busy beside the pull request number.

Store: `usePulls`, unchanged.

## Risks / Trade-offs

- [Colour alone does not tell the states apart] → The button's name and tooltip state the status in words.
- [The dot turns grey briefly after a push] → The old result no longer applies; the new one follows once loaded.
