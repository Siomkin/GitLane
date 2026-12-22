import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Language } from "@/lib/highlight";
import { FileSourceView } from "./FileSourceView";
import { computeLineChanges } from "./lineChanges";

describe("FileSourceView change bars", () => {
  it("paints uncommitted-change bars against the baseline in read-only view", () => {
    const changes = computeLineChanges(["a", "b", "c"], ["a", "B!", "c"]); // line 2 modified
    const { container } = render(
      <FileSourceView
        shownLines={["a", "B!", "c"]}
        totalLines={3}
        maxRenderLines={20000}
        lang={Language.Generic}
        changes={changes}
      />,
    );
    // The change bar is the only span painted with a `background` (syntax tokens
    // use `color`), so its presence proves the modified line is decorated.
    const bars = container.querySelectorAll('span[style*="background"]');
    expect(bars.length).toBe(1);
  });

  it("renders an EOF deletion caret when the last committed line was removed", () => {
    // Baseline had a trailing line that the working copy dropped.
    const changes = computeLineChanges(["a", "b", "c"], ["a", "b"]);
    expect(changes.deletedAtEnd).toBe(true);
    const { container } = render(
      <FileSourceView
        shownLines={["a", "b"]}
        totalLines={2}
        maxRenderLines={20000}
        lang={Language.Generic}
        changes={changes}
      />,
    );
    // The caret is a zero-size triangle drawn with a top border (not a background).
    const carets = container.querySelectorAll('span[style*="border-top"]');
    expect(carets.length).toBe(1);
  });

  it("paints no bars when there are no changes", () => {
    const { container } = render(
      <FileSourceView
        shownLines={["a", "b"]}
        totalLines={2}
        maxRenderLines={20000}
        lang={Language.Generic}
        changes={computeLineChanges(["a", "b"], ["a", "b"])}
      />,
    );
    expect(container.querySelectorAll('span[style*="background"]').length).toBe(0);
  });
});

describe("FileSourceView long files", () => {
  const longFile = (name: string) => Array.from({ length: 5000 }, (_, i) => `${name}-${i + 1}`);
  const view = (shownLines: string[]) => (
    <FileSourceView
      shownLines={shownLines}
      totalLines={shownLines.length}
      maxRenderLines={20000}
      lang={Language.Generic}
      changes={null}
    />
  );
  const row = (container: HTMLElement, index: number) => container.querySelector(`[data-index="${index}"]`);

  it("mounts only the rows near the viewport, plus the widest line", () => {
    const lines = longFile("line");
    lines[3000] = "wide ".repeat(50);
    const { container } = render(view(lines));
    expect(container.textContent).toContain("line-1");
    expect(container.textContent).not.toContain("line-5000");
    // The widest line stays mounted: it sets the sideways scroll width.
    expect(row(container, 3000)).toHaveTextContent("wide wide");
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(100);
  });

  it("shows the new content when the file changes, with or without a new length", () => {
    const { container, rerender } = render(view(longFile("old")));
    rerender(view(longFile("new")));
    expect(row(container, 0)).toHaveTextContent("new-1");
    expect(container.textContent).not.toContain("old-");
    rerender(view(["only"]));
    expect(container.querySelectorAll("[data-index]").length).toBe(1);
    expect(row(container, 0)).toHaveTextContent("only");
  });
});
