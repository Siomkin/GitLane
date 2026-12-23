import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import type { FileDiff } from "@/lib/api";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n/instance";
import { DiffWhitespace } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { installMockResizeObserver as installBaseResizeObserver } from "@/test/mockResizeObserver";
import { ReviewHeader } from "./ReviewHeader";

const textFile: FileDiff = {
  path: "src/features/review/deeply/nested/ReviewHeaderExample.tsx",
  status: "M",
  add: 12,
  del: 4,
  binary: false,
  truncated: false,
  hunks: [],
};

const markdownFile: FileDiff = {
  ...textFile,
  path: "docs/guides/README.md",
};

const binaryFile: FileDiff = {
  ...textFile,
  path: "assets/images/logo.png",
  binary: true,
};

function installMockResizeObserver() {
  const observer = installBaseResizeObserver();
  return {
    resizeHeader: (container: HTMLElement, width: number) =>
      observer.resize(container.firstElementChild!, width),
    resizeControls: (container: HTMLElement, width: number) =>
      observer.resize(container.firstElementChild!.lastElementChild!, width),
    restore: observer.restore,
  };
}

function baseProps(overrides: Partial<Parameters<typeof ReviewHeader>[0]> = {}) {
  return {
    file: textFile,
    mode: "unified" as const,
    onModeChange: vi.fn(),
    markdown: false,
    mdView: "code" as const,
    onMdViewChange: vi.fn(),
    onBack: vi.fn(),
    onEdit: vi.fn(),
    ...overrides,
  };
}

function setInlineEditState({ dirty, saving }: { dirty: boolean; saving: boolean }) {
  useRepo.setState({
    fileView: {
      surface: "diff",
      path: textFile.path,
      content: { text: "a\n", binary: false, truncated: false, size: 2 },
      loading: false,
      error: null,
      edit: {
        draft: dirty ? "b\n" : "a\n",
        baseSize: 2,
        baseExpectedState: "lease-1",
        saving,
        error: null,
      },
    },
  });
}

afterEach(() => {
  useRepo.setState({ fileView: null });
  useUi.setState({
    diffWholeFile: false,
    diffWhitespace: DiffWhitespace.None,
  });
  resetToDefaultLocale();
});

describe("ReviewHeader", () => {
  it("degrades from full to compact to overflow and restores full when widened", () => {
    const mock = installMockResizeObserver();
    try {
      const { container } = render(<ReviewHeader {...baseProps()} />);

      expect(screen.getByText("src/features/review/deeply/nested/")).toBeInTheDocument();
      expect(screen.getByText("Esc")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("Edit");
      expect(screen.getByRole("button", { name: "Back to commit graph (Esc)" })).toHaveTextContent("Graph");
      expect(screen.getByRole("button", { name: "Unified" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Split" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.queryByRole("button", { name: "More diff view options" })).toBeNull();

      mock.resizeHeader(container, 700);
      expect(screen.queryByText("src/features/review/deeply/nested/")).toBeNull();
      expect(screen.queryByText("Esc")).toBeNull();
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("");
      expect(screen.getByRole("button", { name: "Back to commit graph (Esc)" })).toHaveTextContent("");
      expect(screen.getByRole("button", { name: "Unified" })).toBeInTheDocument();

      mock.resizeHeader(container, 500);
      expect(screen.queryByRole("button", { name: "Unified" })).toBeNull();
      const overflowBtn = screen.getByRole("button", { name: "More diff view options" });
      expect(overflowBtn).toHaveAttribute("aria-haspopup", "dialog");
      expect(overflowBtn).toHaveAttribute("aria-expanded", "false");

      mock.resizeHeader(container, 900);
      expect(screen.getByText("src/features/review/deeply/nested/")).toBeInTheDocument();
      expect(screen.getByText("Esc")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("Edit");
      expect(screen.queryByRole("button", { name: "More diff view options" })).toBeNull();
    } finally {
      mock.restore();
    }
  });

  it("shows the difference position except in the overflow tier", () => {
    const mock = installMockResizeObserver();
    try {
      const { container } = render(
        <ReviewHeader {...baseProps({ onStepDifference: vi.fn(), differencePosition: { current: 1, total: 3 } })} />,
      );
      mock.resizeHeader(container, 1000);
      expect(screen.getByText("2 / 3").className).toContain("whitespace-nowrap");
      mock.resizeHeader(container, 700);
      expect(screen.getByText("2 / 3")).toBeInTheDocument();
      mock.resizeHeader(container, 500);
      expect(screen.queryByText("2 / 3")).toBeNull();
      expect(screen.getByRole("button", { name: "Next difference" })).toBeInTheDocument();
    } finally {
      mock.restore();
    }
  });

  it("uses markdown and markdown-preview thresholds with programmatic aria-pressed state", () => {
    const mock = installMockResizeObserver();
    const onMdViewChange = vi.fn();
    try {
      const { container, rerender } = render(
        <ReviewHeader {...baseProps({ file: markdownFile, markdown: true, onMdViewChange })} />,
      );

      expect(screen.getByRole("button", { name: "Code" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "false");

      mock.resizeHeader(container, 850);
      expect(screen.getByRole("button", { name: "Code" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "More diff view options" })).toBeNull();

      mock.resizeHeader(container, 700);
      const overflowBtn = screen.getByRole("button", { name: "More diff view options" });
      fireEvent.click(overflowBtn);
      fireEvent.click(screen.getByRole("button", { name: "Preview" }));
      expect(onMdViewChange).toHaveBeenCalledWith("preview");

      rerender(
        <ReviewHeader
          {...baseProps({ file: markdownFile, markdown: true, mdView: "preview", onMdViewChange })}
        />,
      );
      mock.resizeHeader(container, 340);
      expect(screen.queryByRole("button", { name: "Code" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "More diff view options" }));
      expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");

      mock.resizeHeader(container, 520);
      expect(screen.getByRole("button", { name: "Code" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("");

      mock.resizeHeader(container, 620);
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("Edit");
    } finally {
      mock.restore();
    }
  });

  it("renders accessible icon-only inline-edit controls at 300px across dirty, saving, and clean transitions", () => {
    const mock = installMockResizeObserver();
    try {
      setInlineEditState({ dirty: true, saving: false });
      const { container, rerender } = render(<ReviewHeader {...baseProps()} />);

      mock.resizeHeader(container, 300);
      expect(screen.queryByRole("button", { name: "More diff view options" })).toBeNull();
      const revertBtn = screen.getByRole("button", { name: "Revert" });
      const saveBtn = screen.getByRole("button", { name: "Save" });
      const doneBtn = screen.getByRole("button", { name: "Done" });
      expect(revertBtn).toHaveTextContent("");
      expect(revertBtn).toBeEnabled();
      expect(saveBtn).toHaveTextContent("");
      expect(saveBtn).toBeEnabled();
      expect(saveBtn).toHaveAttribute("aria-busy", "false");
      expect(doneBtn).toHaveTextContent("");

      // Transition to saving state at 300px: Save keeps accessible name and marks aria-busy.
      act(() => setInlineEditState({ dirty: true, saving: true }));
      rerender(<ReviewHeader {...baseProps()} />);
      const savingBtn = screen.getByRole("button", { name: "Saving…" });
      expect(savingBtn).toHaveTextContent("");
      expect(savingBtn).toBeDisabled();
      expect(savingBtn).toHaveAttribute("aria-busy", "true");
      expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();

      // Transition to clean state at 300px, then widen to 560px to restore text labels.
      act(() => setInlineEditState({ dirty: false, saving: false }));
      rerender(<ReviewHeader {...baseProps()} />);
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Revert" })).toBeDisabled();

      mock.resizeHeader(container, 560);
      expect(screen.getByRole("button", { name: "Revert" })).toHaveTextContent("Revert");
      expect(screen.getByRole("button", { name: "Save" })).toHaveTextContent("Save");
      expect(screen.getByRole("button", { name: "Done" })).toHaveTextContent("Done");
    } finally {
      mock.restore();
    }
  });

  it("keeps binary headers out of overflow", () => {
    const mock = installMockResizeObserver();
    try {
      const { container } = render(<ReviewHeader {...baseProps({ file: binaryFile })} />);
      mock.resizeHeader(container, 300);
      expect(screen.queryByRole("button", { name: "More diff view options" })).toBeNull();
      expect(screen.getByRole("button", { name: "Back to commit graph (Esc)" })).toHaveTextContent("");
    } finally {
      mock.restore();
    }
  });

  it("updates diff view settings from the overflow menu and dismisses on Escape without calling onBack", async () => {
    const mock = installMockResizeObserver();
    const onModeChange = vi.fn();
    const onBack = vi.fn();
    function Harness() {
      useWorkspaceEscape(onBack);
      return <ReviewHeader {...baseProps({ onModeChange, onBack })} />;
    }
    try {
      const { container } = render(<Harness />);
      mock.resizeHeader(container, 500);

      fireEvent.click(screen.getByRole("button", { name: "More diff view options" }));
      expect(screen.getByRole("dialog", { name: "More diff view options" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      expect(onModeChange).toHaveBeenCalledWith("split");

      fireEvent.click(screen.getByRole("button", { name: "Full file" }));
      expect(useUi.getState().diffWholeFile).toBe(true);

      fireEvent.change(screen.getByRole("combobox", { name: "Whitespace diff filter" }), {
        target: { value: DiffWhitespace.All },
      });
      expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.All);

      const overflowTrigger = screen.getByRole("button", { name: "More diff view options" });
      screen.getByRole("button", { name: "Split" }).focus();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "More diff view options" })).toBeNull();
      await waitFor(() => expect(overflowTrigger).toHaveFocus());
      expect(onBack).not.toHaveBeenCalled();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onBack).toHaveBeenCalledTimes(1);
    } finally {
      mock.restore();
    }
  });

  it("does not oscillate across repeated resizes around a measured breakpoint and resets on locale change", async () => {
    const mock = installMockResizeObserver();
    try {
      const { container } = render(<ReviewHeader {...baseProps()} />);

      // Header at 700px (compact baseline); toolbar reports 540px wide via ResizeObserver.
      mock.resizeHeader(container, 700);
      mock.resizeControls(container, 540);
      // 540 + 42 + 180 = 762 > 700 -> escalates to overflow.
      expect(screen.getByRole("button", { name: "More diff view options" })).toBeInTheDocument();

      // Now in overflow, toolbar shrinks to 110px — must STAY in overflow across repeated updates.
      mock.resizeControls(container, 110);
      mock.resizeHeader(container, 720);
      mock.resizeHeader(container, 760);
      expect(screen.getByRole("button", { name: "More diff view options" })).toBeInTheDocument();

      // Switching locale at 720px (still BELOW cached 762px) must invalidate the cache
      // and restore compact inline controls without any resize event.
      mock.resizeHeader(container, 720);
      expect(screen.getByRole("button", { name: "More diff view options" })).toBeInTheDocument();
      await act(async () => {
        await applyLocale("zh-CN");
      });
      expect(screen.queryByRole("button", { name: "更多差异视图选项" })).toBeNull();
      expect(screen.getByRole("button", { name: "统一" })).toBeInTheDocument();
    } finally {
      mock.restore();
    }
  });

  it("applies adaptive full threshold when controls measure before header width arrives", () => {
    const mock = installMockResizeObserver();
    try {
      const { container } = render(<ReviewHeader {...baseProps()} />);

      // Controls report 620px while headerWidth is still 0 (threshold update skipped).
      mock.resizeControls(container, 620);
      // Header then reports 860px: above static 820 full threshold, but below 620 + 42 + 260 = 922.
      mock.resizeHeader(container, 860);
      expect(screen.getByRole("button", { name: "Edit" })).toHaveTextContent("");
      expect(screen.queryByText("Esc")).toBeNull();
    } finally {
      mock.restore();
    }
  });

  it("keeps Chinese toolbar buttons non-wrapping and non-shrinking", async () => {
    await applyLocale("zh-CN");
    render(<ReviewHeader {...baseProps({ markdown: true })} />);

    for (const label of ["代码", "预览", "更改", "完整文件", "统一", "并排", "编辑"]) {
      const btn = screen.getByRole("button", { name: label });
      expect(btn.className).toContain("whitespace-nowrap");
      expect(btn.className).toContain("shrink-0");
    }
    const graphBtn = screen.getByRole("button", { name: /返回提交图/ });
    expect(graphBtn.className).toContain("whitespace-nowrap");
    expect(graphBtn.className).toMatch(/\b(flex-none|shrink-0)\b/);
  });

  it("hides secondary metadata when large counts overflow the budget and restores when counts shrink at the same width", () => {
    const mock = installMockResizeObserver();
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
      configurable: true,
      value(this: HTMLElement) {
        const text = this.textContent ?? "";
        if (text.includes("+12345")) {
          return { width: 120, height: 18, top: 0, left: 0, right: 120, bottom: 18, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
        }
        if (text.includes("+2")) {
          return { width: 42, height: 18, top: 0, left: 0, right: 42, bottom: 18, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
        }
        return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      },
    });
    try {
      const { container, rerender } = render(
        <ReviewHeader {...baseProps({ file: { ...textFile, add: 12345, del: 6789 } })} />,
      );
      mock.resizeHeader(container, 350);
      mock.resizeControls(container, 120);
      // Available budget at 350px is 350 - 42 - 120 - 128 = 60px; 120 + 8 > 60 -> hidden.
      expect(screen.queryByText("+12345")).toBeNull();

      // Same 350px width, smaller counts (42 + 8 = 50 <= 60) -> measured again and restored,
      // though the hidden badge had no width for the new counts yet.
      rerender(<ReviewHeader {...baseProps({ file: { ...textFile, add: 2, del: 1 } })} />);
      expect(screen.getByText("+2")).toBeInTheDocument();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
        configurable: true,
        value: originalRect,
      });
      mock.restore();
    }
  });
});
