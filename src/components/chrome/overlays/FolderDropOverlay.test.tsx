import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { FolderDropOverlay } from "./FolderDropOverlay";

describe("FolderDropOverlay", () => {
  it("shows the drop hint and subhint across the whole window", () => {
    render(<FolderDropOverlay />);
    expect(screen.getByText("Drop to open the folder as a repository")).toBeInTheDocument();
    expect(
      screen.getByText("Subfolders re-root automatically · plain folders prompt to git init"),
    ).toBeInTheDocument();
  });

  it("is decorative and never intercepts the drop", () => {
    // The drop belongs to the webview's native drag handler; a DOM overlay
    // that swallowed pointer events could not affect it, but it could break
    // rendering beneath — keep it pointer-events-none and aria-hidden.
    const { container } = render(<FolderDropOverlay />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.className).toContain("pointer-events-none");
    expect(root.className).toContain("fixed");
  });
});
