import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StagedResult } from "./StagedResult";

describe("StagedResult", () => {
  it("shows every line of a short file, without a row for the final newline", () => {
    const { container } = render(<StagedResult text={"one\n\nthree\n"} />);
    const rows = container.querySelectorAll("[data-index]");
    expect(rows).toHaveLength(3);
    expect(rows[2]).toHaveTextContent("3three");
  });

  it("mounts only the lines near the viewport of a long file", () => {
    const text = Array.from({ length: 5000 }, (_, i) => `line-${i + 1}`).join("\n");
    const { container } = render(<StagedResult text={text} />);
    expect(container.textContent).toContain("line-1");
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(100);
  });
});
