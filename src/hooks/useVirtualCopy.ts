import { useEffect, useRef, useState, type RefObject } from "react";
import { scrollParent } from "./useVirtualRows";

interface CopyList {
  el: HTMLElement;
  count: number;
  /** A line's text, whether or not its row is mounted. */
  text: (index: number) => string;
}

/** Every mounted virtual list. Shared, because one selection can span several. */
const lists = new Set<CopyList>();
/** The scroll container last clicked in, which ⌘A / Ctrl-A selects. */
let clicked: HTMLElement | null = null;
/** Set by ⌘A until the selection is dropped: the browser can only select the
 * mounted rows, so the DOM selection cannot say "everything". */
let allIn: HTMLElement | null = null;

const isEditable = (node: EventTarget | null) =>
  node instanceof HTMLElement && node.closest("input, textarea, [contenteditable='true']") !== null;

/** Lists whose text the user can select: not an editor's painted backdrop. */
const selectable = () =>
  [...lists]
    .filter(({ el }) => el.isConnected && !el.closest("[aria-hidden='true'], button"))
    .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

/** The row holding a selection boundary, if the boundary is inside this list. */
function rowAt(el: HTMLElement, node: Node | null, offset: number): HTMLElement | null {
  if (!node || !el.contains(node)) return null;
  if (node === el) return (el.children[Math.min(offset, el.children.length - 1)] as HTMLElement | undefined) ?? null;
  let row: Node = node;
  while (row.parentNode && row.parentNode !== el) row = row.parentNode;
  return row instanceof HTMLElement ? row : null;
}

/** How far into the row's code a boundary is. Code sits in a `data-code` element
 * between the line number and any buttons, which are not part of the text. */
function codeOffset(row: HTMLElement, node: Node, offset: number, length: number): number {
  const code = row.querySelector("[data-code]") ?? row;
  const range = document.createRange();
  range.selectNodeContents(code);
  const side = range.comparePoint(node, offset);
  if (side !== 0) return side < 0 ? 0 : length;
  range.setEnd(node, offset);
  return Math.min(range.toString().length, length);
}

/** Whether the page has no text after the selection. The Edit menu's Select All
 * ends in the last mounted row when a list comes last, but means all of it. */
function endsPage(range: Range): boolean {
  const rest = document.createRange();
  rest.selectNodeContents(document.body);
  rest.setStart(range.endContainer, range.endOffset);
  return rest.toString().trim() === "";
}

function listText({ el, count, text }: CopyList, range: Range | null): { text: string; complete: boolean } {
  const first = range && rowAt(el, range.startContainer, range.startOffset);
  const last = range && !endsPage(range) ? rowAt(el, range.endContainer, range.endOffset) : null;
  const from = first ? Number(first.dataset.index) : 0;
  const to = last ? Number(last.dataset.index) : count - 1;
  const out: string[] = [];
  for (let i = from; i <= to; i++) out.push(text(i));
  // End first: on a one-line selection, cutting the start would shift it.
  if (range && last && out.length > 0) {
    const line = out[out.length - 1];
    out[out.length - 1] = line.slice(0, codeOffset(last, range.endContainer, range.endOffset, line.length));
  }
  if (range && first && out.length > 0) {
    out[0] = out[0].slice(codeOffset(first, range.startContainer, range.startOffset, text(from).length));
  }
  const mounted = [...el.children].filter((row) => {
    const index = Number((row as HTMLElement).dataset.index);
    return index >= from && index <= to;
  });
  return { text: out.join("\n"), complete: mounted.length >= to - from + 1 };
}

function onCopy(event: ClipboardEvent) {
  if (isEditable(event.target) || isEditable(document.activeElement)) return;
  const selection = document.getSelection();
  const scope = allIn;
  const range = !scope && selection && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  if (!scope && !range) return;
  const parts = selectable()
    .filter(({ el }) => (scope ? scope.contains(el) : range?.intersectsNode(el)))
    .map((list) => listText(list, range));
  // Everything selected is in the page, so the browser's own copy is right.
  if (parts.every((part) => part.complete)) return;
  event.clipboardData?.setData("text/plain", parts.map((part) => part.text).join("\n"));
  event.preventDefault();
}

function onPointerDown(event: Event) {
  allIn = null;
  const target = event.target instanceof Element ? event.target : null;
  // Starting from a child lets the target itself be the scroll container.
  clicked = target && scrollParent(target.firstElementChild ?? target);
}

/** By letter, as the system's own Select All is: on AZERTY the `KeyA` position is
 * Q. The position only decides for layouts that type no Latin letter there. */
const isSelectAll = (event: KeyboardEvent) =>
  event.key.toLowerCase() === "a" || (event.code === "KeyA" && !/^[a-z]$/i.test(event.key));

function onKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || !isSelectAll(event)) return;
  if (event.shiftKey || event.altKey || isEditable(event.target)) return;
  const scope = clicked;
  if (!scope?.isConnected || !selectable().some(({ el }) => scope.contains(el))) return;
  event.preventDefault();
  document.getSelection()?.selectAllChildren(scope);
  allIn = scope;
}

function register(list: CopyList) {
  if (lists.size === 0) {
    document.addEventListener("copy", onCopy);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
  }
  lists.add(list);
  return () => {
    lists.delete(list);
    if (lists.size > 0) return;
    document.removeEventListener("copy", onCopy);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown);
    clicked = null;
    allIn = null;
  };
}

/** Makes copying from a virtual list give every selected line, not only the
 * mounted ones. `listRef`'s children must be the rows, each with `data-index`.
 * Returns the rows where the selection starts and ends: keep them mounted, or
 * the browser drops the selection when they scroll away. */
export function useVirtualCopy(
  listRef: RefObject<HTMLElement | null>,
  count: number,
  text: (index: number) => string,
): number[] {
  const [ends, setEnds] = useState<number[]>([]);
  const list = useRef<CopyList | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const entry: CopyList = { el, count: 0, text: () => "" };
    list.current = entry;
    const unregister = register(entry);
    const onSelection = () => {
      const selection = document.getSelection();
      const next: number[] = [];
      if (selection && !selection.isCollapsed) {
        for (const row of [
          rowAt(el, selection.anchorNode, selection.anchorOffset),
          rowAt(el, selection.focusNode, selection.focusOffset),
        ]) {
          if (row) next.push(Number(row.dataset.index));
        }
      }
      setEnds((prev) => (prev.join() === next.join() ? prev : next));
    };
    document.addEventListener("selectionchange", onSelection);
    return () => {
      document.removeEventListener("selectionchange", onSelection);
      unregister();
    };
  }, [listRef]);

  useEffect(() => {
    if (list.current) Object.assign(list.current, { count, text });
  }, [count, text]);

  return ends;
}
