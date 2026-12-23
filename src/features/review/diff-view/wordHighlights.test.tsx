import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { FileDiff } from "@/lib/api";
import { DIFF_ADD_WORD } from "@/lib/diffTones";
import { LINE_PREVIEW_CHARS } from "./rows/DiffLineText";
import { SplitDiff } from "./SplitDiff";
import { UnifiedDiff } from "./UnifiedDiff";
import { VirtualUnifiedDiffBody } from "./VirtualUnifiedDiffBody";

// No layout in the DOM test environment: give the virtual list a viewport and
// rows a height, as ReviewWorkspace.test.tsx does.
beforeAll(() => {
  const isScroll = (el: HTMLElement) => /(review-(unified|split)|inspect)-scroll/.test(el.getAttribute("data-testid") ?? "");
  const rect = (height: number) =>
    ({ height, width: 600, top: 0, left: 0, right: 600, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return isScroll(this) ? 400 : 19;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 600 });
  // virtual-core sizes the scroll viewport from clientHeight/clientWidth.
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      return this.offsetHeight;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return this.offsetWidth;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    value(this: HTMLElement) {
      if (this.hasAttribute("data-index")) return rect(19);
      return rect(isScroll(this) ? 400 : 0);
    },
  });
});

const file: FileDiff = {
  path: "notes.txt",
  status: "M",
  add: 1,
  del: 1,
  binary: false,
  truncated: false,
  hunks: [
    {
      header: "@@ -1,2 +1,2 @@",
      lines: [
        { kind: "ctx", oldNo: 1, newNo: 1, content: "line 1" },
        { kind: "del", oldNo: 2, newNo: null, content: "line 2" },
        { kind: "add", oldNo: null, newNo: 2, content: "line 2 changed" },
      ],
    },
  ],
};

const markedWord = () => {
  const word = screen.getByText("changed");
  return word.style.background.replace(/\s/g, "");
};

describe("changed-word highlights", () => {
  it("tints the changed word in the unified view", () => {
    render(<UnifiedDiff file={file} hunkAction={null} surface="test" />);
    expect(markedWord()).toBe(DIFF_ADD_WORD);
  });

  it("tints the changed word in the split view", () => {
    render(<SplitDiff file={file} hunkAction={null} surface="test" />);
    expect(markedWord()).toBe(DIFF_ADD_WORD);
  });
});

describe("syntax colours", () => {
  // YAML reads this line as one comment; the generic tokenizer splits it.
  const comment = "# note: it is fine";
  const commented = (path: string): FileDiff => ({
    ...file,
    path,
    hunks: [{ header: "@@ -1 +1 @@", lines: [{ kind: "add", oldNo: null, newNo: 1, content: comment }] }],
  });

  it.each([
    ["unified", (f: FileDiff) => <UnifiedDiff file={f} hunkAction={null} surface="test" />],
    ["split", (f: FileDiff) => <SplitDiff file={f} hunkAction={null} surface="test" />],
    ["history", (f: FileDiff) => <VirtualUnifiedDiffBody hunks={f.hunks} file={f} testId="inspect-scroll" />],
  ])("follow the file's language in the %s view", (_name, view) => {
    const { unmount } = render(view(commented("a.yml")));
    expect(screen.getByText(comment).style.color).not.toBe("");
    unmount();
    const { container } = render(view(commented("a.ts")));
    expect(screen.queryByText(comment)).toBeNull();
    expect(container.textContent).toContain(comment);
  });
});

describe("very long lines", () => {
  const long = "x".repeat(LINE_PREVIEW_CHARS) + "y".repeat(LINE_PREVIEW_CHARS);
  const longFile: FileDiff = {
    ...file,
    del: 0,
    hunks: [{ header: "@@ -0,0 +1 @@", lines: [{ kind: "add", oldNo: null, newNo: 1, content: long }] }],
  };

  it.each([
    ["unified", UnifiedDiff],
    ["split", SplitDiff],
  ])("cuts the line in the %s view until asked for more", (_name, View) => {
    const { container } = render(<View file={longFile} hunkAction={null} surface="test" />);
    expect(container.textContent).toContain("x".repeat(LINE_PREVIEW_CHARS));
    expect(container.textContent).not.toContain("xy");
    fireEvent.click(screen.getByRole("button", { name: /show more/ }));
    expect(container.textContent).toContain(long);
    expect(screen.queryByRole("button", { name: /show more/ })).toBeNull();
  });
});
