# Spec Delta

## ADDED Requirements

### Requirement: Date / Time column displays the year for commits outside the current local year

The commit history Date / Time column MUST format commit and stash-context timestamps using the user's local timezone and active locale: timestamps in the current local calendar year MUST display a compact month-and-day label without a year, while timestamps in any other calendar year MUST include the four-digit year. Out-of-range or non-finite timestamps MUST degrade safely without throwing.

#### Scenario: Current-year commit shows compact month and day
- **WHEN** the commit history renders a commit or stash-context row whose timestamp falls in the current local calendar year
- **THEN** the Date / Time cell displays the localized month and day without a year (for example, `Jun 22` in English or `6月22日` in Simplified Chinese)

#### Scenario: Previous-year commit includes the year
- **WHEN** the commit history renders a commit or stash-context row whose timestamp falls in a different local calendar year than today
- **THEN** the Date / Time cell displays the localized date including the year (for example, `Jun 22, 2024` in English or `2024年6月22日` in Simplified Chinese)

#### Scenario: Year boundary follows local timezone rather than UTC
- **WHEN** a commit timestamp occurs on December 31 or January 1 across a UTC day boundary
- **THEN** whether the year is shown matches the calendar year of the formatted date in the user's local timezone

### Requirement: Date / Time cell exposes the full commit timestamp on hover and contains overflow in custom layouts

When a commit or stash-context row has a valid timestamp, its Date / Time cell MUST expose the full localized date and time (including year, month, day, hour, and minute) via a native tooltip (`title`). In custom column layouts, the default Date / Time column width MUST fit year-bearing localized dates without clipping, and narrower user-resized widths MUST clip overflow inside the Date / Time cell rather than bleeding into adjacent columns.

#### Scenario: Hovering a commit date cell reveals the full timestamp tooltip
- **WHEN** the commit history renders a commit or stash-context row with a valid timestamp
- **THEN** the Date / Time cell has a `title` attribute containing the localized full date and time

#### Scenario: Invalid timestamp omits the tooltip
- **WHEN** a commit or stash-context row has an out-of-range or non-finite timestamp
- **THEN** the Date / Time cell does not attach an invalid-date tooltip string

#### Scenario: Custom column layout contains narrowed Date / Time cells
- **WHEN** custom columns are active and the Date / Time column is narrower than a year-bearing date string
- **THEN** the Date / Time cell clips or truncates its content within its own column bounds without overlapping neighboring columns

### Requirement: Commit node hover card displays the full commit timestamp

When the commit node hover card is shown for a commit with a valid timestamp, it MUST display the full localized commit date and time alongside the author details while continuing to clamp cleanly within the viewport.

#### Scenario: Hovering a commit node shows author details and full commit timestamp
- **WHEN** the user hovers over a commit node that renders the node hover card
- **THEN** the hover card displays the author name, full email, and localized full commit date and time (including year, month, day, hour, and minute)
