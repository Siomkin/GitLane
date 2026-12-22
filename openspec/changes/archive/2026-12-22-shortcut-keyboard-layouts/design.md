# Design

## Context

Matching, recording, and conflict detection all read a key through one function in `src/lib/shortcuts/keyCodes.ts`. Bindings are stored as US `KeyboardEvent.code` names.

## Decisions

### Resolve the event, keep the binding format

`keyCodeOf` turns an event into the US code of its printed character. The registry, saved overrides, and labels stay as they are. Storing characters instead would need a migration for no user-visible gain.

### Order of evidence

1. A Latin letter in `event.key`.
2. With Option/Alt held, `event.keyCode`, which still names the letter when macOS types a symbol. WebKit reports it per layout.
3. Unshifted punctuation in `event.key`.
4. The position, for everything else.

A symbol typed at a letter's US position resolves to nothing, so AZERTY `?` is not taken for M.

### No migration for saved overrides

The layout a shortcut was recorded on is not stored, so positions cannot be converted. The new behavior matches the label users already saw.

## Alternatives rejected

- **TanStack Hotkeys:** solves the same layout problem, but replaces the registry, saved format, and dispatcher for one matching rule.
