import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installMockResizeObserver } from "@/test/mockResizeObserver";
import { FileViewHeader } from "./FileViewHeader";
import { FileViewMode } from "./mode";

let observer: ReturnType<typeof installMockResizeObserver> | null = null;

afterEach(() => {
  observer?.restore();
  observer = null;
});

describe("FileViewHeader narrow layout", () => {
  it("hides stats and renders compact icon-only edit controls at 300px", () => {
    observer = installMockResizeObserver();
    const { container } = render(
      <FileViewHeader
        path="src/features/review/ReviewHeader.tsx"
        totalLines={240}
        size={8192}
        showPreview={false}
        mode={FileViewMode.Source}
        onMode={vi.fn()}
        editable
        editing
        dirty
        saving={false}
        onEdit={vi.fn()}
        onDoneEdit={vi.fn()}
        onSave={vi.fn()}
        onRevert={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/240/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveTextContent("Save");

    observer.resize(container.firstElementChild!, 300);
    expect(screen.queryByText(/240/)).toBeNull();
    expect(screen.getByRole("button", { name: "Revert" })).toHaveTextContent("");
    expect(screen.getByRole("button", { name: "Save" })).toHaveTextContent("");
    expect(screen.getByRole("button", { name: "Done" })).toHaveTextContent("");
  });
});
