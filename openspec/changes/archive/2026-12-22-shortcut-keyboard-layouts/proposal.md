# Match shortcuts by the printed key

## Why

Shortcuts match the key's US position. On French (AZERTY) and German (QWERTZ) keyboards the letters sit elsewhere, so `⌘Z` does nothing while the key labelled W or Y runs Undo merge, and `⌘,` does not open Settings on AZERTY. Settings shows a letter the user cannot press.

## What Changes

- Shortcuts match the character printed on the key. The position still decides when the layout types no Latin character there, such as Cyrillic.
- The digit row keeps matching by position, because AZERTY types symbols there.
- Recording a shortcut stores the printed character, so Settings shows the key that was pressed.

## Capabilities

### Modified Capabilities

- `chrome/overlays`: the shortcut matching requirement changes from physical key to printed key.
- `chrome/keyboard-shortcuts`: recording captures the printed key.

## Impact

- `src/lib/shortcuts/keyCodes.ts` (`keyCodeOf`) and everything that matches through it.
- A custom shortcut saved on a non-US Latin layout now follows the letter Settings already displayed for it, not the position it was recorded at. The saved format does not change.
