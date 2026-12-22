import { fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Language } from "@/lib/highlight";
import { isMac } from "@/lib/platform";
import { FileEditor, LINE_H } from "./FileEditor";

const mod = isMac ? { metaKey: true } : { ctrlKey: true };
const otherMod = isMac ? { ctrlKey: true } : { metaKey: true };

const renderEditor = (onSave: () => void) =>
  render(
    <FileEditor
      draft="edited"
      dirty
      saving={false}
      error={null}
      lang={Language.Generic}
      baseline={null}
      onChange={() => {}}
      onSave={onSave}
    />,
  );

describe("FileEditor save shortcut", () => {
  it("saves by physical key on a non-Latin layout", () => {
    const onSave = vi.fn();
    renderEditor(onSave);
    // Russian layout: the S key reports `key: "ы"`, `code: "KeyS"`.
    fireEvent.keyDown(window, { ...mod, code: "KeyS", key: "ы" });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("ignores the other platform's modifier", () => {
    const onSave = vi.fn();
    renderEditor(onSave);
    fireEvent.keyDown(window, { ...otherMod, code: "KeyS", key: "s" });
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("FileEditor long files", () => {
  const editor = (draft: string) => (
    <FileEditor
      draft={draft}
      dirty={false}
      saving={false}
      error={null}
      lang={Language.Generic}
      baseline={null}
      onChange={() => {}}
      onSave={() => {}}
    />
  );
  // There is no layout here, so give the textarea the viewport height it reports.
  beforeEach(() => {
    vi.spyOn(HTMLTextAreaElement.prototype, "clientHeight", "get").mockReturnValue(600);
  });
  afterEach(() => vi.restoreAllMocks());
  const lines = (count: number) => Array.from({ length: count }, (_, i) => `line-${i + 1}`);

  it("mounts only the lines near the viewport, but keeps the whole draft in the textarea", () => {
    const draft = lines(5000).join("\n");
    const { container } = render(editor(draft));
    const backdrop = container.querySelector("pre");
    expect(backdrop?.querySelector('[data-index="0"]')).toHaveTextContent("line-1");
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(250);
    expect(container.querySelector("textarea")?.value).toBe(draft);
  });

  // happy-dom has no WebKit slowdown to measure, so this pins the workaround itself (#804).
  it("reassigns the text after mount, with the caret at the start", () => {
    const setValue = vi.spyOn(HTMLTextAreaElement.prototype, "value", "set");
    const draft = lines(3).join("\n");
    const { container } = render(editor(draft));
    expect(setValue.mock.calls.slice(-2)).toEqual([[""], [draft]]);
    expect(container.querySelector("textarea")).toHaveProperty("selectionStart", 0);
  });

  it("mounts the lines scrolled to, in the gutter and the backdrop", async () => {
    const { container } = render(editor(lines(5000).join("\n")));
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.scrollTop = 4000 * LINE_H;
    fireEvent.scroll(textarea);
    await waitFor(() => expect(container.querySelectorAll('[data-index="4000"]')).toHaveLength(2));
    expect(container.querySelector("pre")).toHaveTextContent("line-4001");
    expect(container.querySelector('[data-index="10"]')).toBeNull();
  });

  it("drops the rows of deleted lines", () => {
    const { container, rerender } = render(editor(lines(5000).join("\n")));
    rerender(editor("only"));
    const backdrop = container.querySelector("pre");
    expect(backdrop?.querySelectorAll("[data-index]").length).toBe(1);
    expect(backdrop).toHaveTextContent("only");
  });
});
