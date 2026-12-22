interface ImeKeyEvent {
  keyCode: number;
  isComposing?: boolean;
  /** Present on React's synthetic event, which does not expose `isComposing`. */
  nativeEvent?: { isComposing: boolean };
}

/** Whether a keydown (native or React) belongs to an IME composition, e.g. the
 * Enter that confirms a conversion. WebKit sends that one after `compositionend`,
 * so `isComposing` is already false and only the legacy keyCode 229 marks it. */
export function isImeKey(e: ImeKeyEvent): boolean {
  return (e.nativeEvent ?? e).isComposing === true || e.keyCode === 229;
}
