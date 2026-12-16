// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { ConflictBanner } from "./ConflictBanner";

describe("ConflictBanner", () => {
  it("hides Abort, Skip, and Continue buttons for non-sequencer unmerged conflicts", () => {
    render(
      <ConflictBanner
        kind="unmerged"
        canSkip={false}
        total={2}
        unresolved={2}
        allResolved={false}
        onContinue={vi.fn()}
        onAbort={vi.fn()}
        onSkip={vi.fn()}
      />,
    );

    expect(screen.getByText("Unresolved conflicts")).toBeInTheDocument();
    expect(screen.getByText("2 of 2 files have unresolved conflicts")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders Abort and Continue controls for sequencer operations", () => {
    render(
      <ConflictBanner
        kind="merge"
        canSkip={false}
        total={1}
        unresolved={1}
        allResolved={false}
        onContinue={vi.fn()}
        onAbort={vi.fn()}
        onSkip={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Abort merge" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Commit merge" })).toBeDisabled();
  });
});
