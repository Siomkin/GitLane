// Render-level assertions for the change minimap (GL-162 review): bands are
// drawn for contiguous add/del runs, positioned in rows of the row count, and
// the rail disappears entirely for empty or change-free diffs.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChangeMinimap } from "./ChangeMinimap";
import type { Tone } from "./model/diffTones";

describe("ChangeMinimap", () => {
  it("renders nothing for an empty or change-free tone sequence", () => {
    expect(render(<ChangeMinimap tones={[]} />).container.firstChild).toBeNull();
    expect(
      render(<ChangeMinimap tones={["header", "ctx", "ctx"]} />).container.firstChild,
    ).toBeNull();
  });

  it("merges contiguous same-tone rows into one band, splitting on tone change", () => {
    // rows: header, add, add, ctx, del  →  one add band (len 2), one del band.
    const tones: Tone[] = ["header", "add", "add", "ctx", "del"];
    const { container } = render(<ChangeMinimap tones={tones} />);
    // The box is 5 rows tall: add starts at row 1 and spans 2, del is row 4.
    expect(container.querySelector("svg")).toHaveAttribute("viewBox", "0 0 1 5");
    const [del, add] = container.querySelectorAll("path");
    expect(add).toHaveAttribute("d", "M0 1h1v2h-1z");
    expect(del).toHaveAttribute("d", "M0 4h1v1h-1z");
    // Tones color the bands (add green, del red).
    expect(add.getAttribute("fill")).not.toBe(del.getAttribute("fill"));
  });

  it("draws any number of bands with two elements, each tall enough to see", () => {
    const tones: Tone[] = Array.from({ length: 3000 }, (_, i) => (["add", "del", "ctx"] as const)[i % 3]);
    const { container } = render(<ChangeMinimap tones={tones} />);
    const paths = container.querySelectorAll("path");
    expect(paths).toHaveLength(2);
    expect(paths[0].getAttribute("d")).toMatch(/^M0 1h1v15h-1z/);
  });
});
