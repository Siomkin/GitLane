import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileDiff } from "@/lib/api";
import { DiffWhitespace } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { InspectHeader } from "@/features/history-inspect/InspectHeader";
import { DiffWhitespaceSelect } from "./DiffWhitespaceSelect";
import { ReviewHeader } from "@/features/review/header/ReviewHeader";

const textFile: FileDiff = {
  path: "README.md",
  status: "M",
  add: 2,
  del: 1,
  binary: false,
  truncated: false,
  hunks: [],
};

afterEach(() => {
  useUi.setState({ diffWhitespace: DiffWhitespace.None });
});

describe("DiffWhitespaceSelect", () => {
  it("lists all four modes and forwards changes", () => {
    const onChange = vi.fn();
    render(<DiffWhitespaceSelect value={DiffWhitespace.None} onChange={onChange} />);

    const select = screen.getByRole("combobox", { name: "Whitespace diff filter" });
    expect(select).toHaveValue("none");
    expect(screen.getByRole("option", { name: "Show whitespace" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Ignore EOL whitespace" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Ignore whitespace changes" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Ignore all whitespace" })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: DiffWhitespace.All } });
    expect(onChange).toHaveBeenCalledWith(DiffWhitespace.All);
  });

  it("reads from useUi and updates the persisted preference when uncontrolled", () => {
    render(<DiffWhitespaceSelect />);
    const select = screen.getByRole("combobox", { name: "Whitespace diff filter" });
    fireEvent.change(select, { target: { value: DiffWhitespace.Change } });
    expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.Change);
  });
});

describe("toolbar visibility rules for DiffWhitespaceSelect", () => {
  it("shows in ReviewHeader for text diffs and hides for binary files and markdown preview", () => {
    const baseProps = {
      file: textFile,
      mode: "unified" as const,
      onModeChange: vi.fn(),
      markdown: true,
      mdView: "code" as const,
      onMdViewChange: vi.fn(),
      onBack: vi.fn(),
    };

    const { rerender } = render(<ReviewHeader {...baseProps} />);
    expect(screen.getByRole("combobox", { name: "Whitespace diff filter" })).toBeInTheDocument();

    rerender(<ReviewHeader {...baseProps} mdView="preview" />);
    expect(screen.queryByRole("combobox", { name: "Whitespace diff filter" })).toBeNull();

    rerender(<ReviewHeader {...baseProps} file={{ ...textFile, binary: true }} markdown={false} />);
    expect(screen.queryByRole("combobox", { name: "Whitespace diff filter" })).toBeNull();
  });

  it("shows in InspectHeader for compare and history modes and hides on blame", () => {
    const { rerender } = render(
      <InspectHeader mode="compare" title="Compare" onBack={vi.fn()} />,
    );
    expect(screen.getByRole("combobox", { name: "Whitespace diff filter" })).toBeInTheDocument();

    rerender(
      <InspectHeader
        mode="history"
        title="File history"
        path="src/app.ts"
        onBack={vi.fn()}
        onHistory={vi.fn()}
        onBlame={vi.fn()}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Whitespace diff filter" })).toBeInTheDocument();

    rerender(
      <InspectHeader
        mode="blame"
        title="Blame"
        path="src/app.ts"
        onBack={vi.fn()}
        onHistory={vi.fn()}
        onBlame={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox", { name: "Whitespace diff filter" })).toBeNull();
  });
});
