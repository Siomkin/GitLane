import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n/instance";
import { installMockResizeObserver } from "@/test/mockResizeObserver";
import { InspectHeader } from "./InspectHeader";

let observer: ReturnType<typeof installMockResizeObserver> | null = null;

afterEach(() => {
  observer?.restore();
  observer = null;
  resetToDefaultLocale();
});

describe("InspectHeader narrow layout", () => {
  it("keeps Copy path available in compact History and Blame modes at 300px", () => {
    observer = installMockResizeObserver();
    const onCopyPath = vi.fn();
    const { container, rerender } = render(
      <InspectHeader
        mode="history"
        title="File history"
        path="src/features/review/ReviewHeader.tsx"
        onBack={vi.fn()}
        onCopyPath={onCopyPath}
        onHistory={vi.fn()}
        onBlame={vi.fn()}
      />,
    );

    observer.resize(container.firstElementChild!, 300);
    fireEvent.click(screen.getByRole("button", { name: "Copy path" }));
    expect(onCopyPath).toHaveBeenCalledTimes(1);

    rerender(
      <InspectHeader
        mode="blame"
        title="Blame"
        path="src/features/review/ReviewHeader.tsx"
        onBack={vi.fn()}
        onCopyPath={onCopyPath}
        onHistory={vi.fn()}
        onBlame={vi.fn()}
      />,
    );
    observer.resize(container.firstElementChild!, 300);
    fireEvent.click(screen.getByRole("button", { name: "Copy path" }));
    expect(onCopyPath).toHaveBeenCalledTimes(2);
  });

  it("unmounts overflow on widen or Blame switch so Escape is not intercepted and re-narrowing stays closed", () => {
    observer = installMockResizeObserver();
    const onBack = vi.fn();
    function Harness({ mode }: { mode: "history" | "blame" }) {
      useWorkspaceEscape(onBack);
      return (
        <InspectHeader
          mode={mode}
          title={mode === "history" ? "File history" : "Blame"}
          path="src/app.ts"
          onBack={onBack}
          onHistory={vi.fn()}
          onBlame={vi.fn()}
        />
      );
    }
    const { container, rerender } = render(<Harness mode="history" />);
    const header = container.firstElementChild!;

    observer.resize(header, 500);
    fireEvent.click(screen.getByRole("button", { name: "More diff view options" }));
    expect(screen.getByRole("dialog", { name: "More diff view options" })).toBeInTheDocument();

    // Widen past overflow threshold -> menu unmounts, Escape reaches workspace handler.
    observer.resize(header, 900);
    expect(screen.queryByRole("dialog", { name: "More diff view options" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);

    // Narrowing again must keep the overflow menu closed.
    observer.resize(header, 500);
    expect(screen.queryByRole("dialog", { name: "More diff view options" })).toBeNull();

    // Open overflow, then switch to Blame -> Escape must not be intercepted.
    fireEvent.click(screen.getByRole("button", { name: "More diff view options" }));
    expect(screen.getByRole("dialog", { name: "More diff view options" })).toBeInTheDocument();
    rerender(<Harness mode="blame" />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("uses overflow at 300px/560px and restores inline controls at 860px in German, Russian, and Japanese", async () => {
    observer = installMockResizeObserver();
    for (const [locale, overflowLabel] of [
      ["de", "Weitere Diff-Ansichtsoptionen"],
      ["ru", "Другие параметры просмотра diff"],
      ["ja", "その他の差分表示オプション"],
    ] as const) {
      await applyLocale(locale);
      const { container, unmount } = render(
        <InspectHeader
          mode="history"
          title="History"
          path="src/features/review/ReviewHeader.tsx"
          onBack={vi.fn()}
          onHistory={vi.fn()}
          onBlame={vi.fn()}
        />,
      );
      const header = container.firstElementChild!;

      observer.resize(header, 300);
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.getByRole("button", { name: overflowLabel })).toBeInTheDocument();

      observer.resize(header, 560);
      expect(screen.queryByRole("combobox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: overflowLabel }));
      expect(screen.getByRole("combobox")).toBeInTheDocument();

      observer.resize(header, 860);
      expect(screen.queryByRole("button", { name: overflowLabel })).toBeNull();
      expect(screen.getByRole("combobox")).toBeInTheDocument();
      unmount();
    }
  });
});
