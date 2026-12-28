import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileChange } from "@/lib/api";
import { ChangedFileList } from "./ChangedFileList";
import { FileListView } from "./types";

const file = (path: string, over: Partial<FileChange> = {}): FileChange => ({
  path,
  status: "M",
  add: 1,
  del: 0,
  binary: false,
  ...over,
});

const files = [
  file("README.md"),
  file("src/app.ts"),
  file("src/ui/Bar.tsx"),
  file("src/ui/Foo.tsx"),
];

describe("ChangedFileList", () => {
  it.each([FileListView.Path, FileListView.Tree])("names a renamed file's old path in %s mode", (view) => {
    const renamed = file("src/new.ts", { status: "R", previousPath: "lib/old.ts" });
    const copied = file("src/copy.ts", { status: "C", previousPath: "lib/source.ts" });
    render(<ChangedFileList files={[renamed, copied]} view={view} activePath={null} onSelect={() => {}} />);
    // In the row button's own text, so a screen reader reads it with the file.
    expect(screen.getByRole("button", { name: /new\.ts.*renamed from lib\/old\.ts/ })).toBeInTheDocument();
    // A copy's source is still there: it was not renamed.
    expect(screen.queryByText(/source\.ts/)).not.toBeInTheDocument();
  });

  it("makes room for the old path, so rows below do not overlap", () => {
    const rows = [
      file("a.ts"),
      file("b.ts", { status: "R", previousPath: "old.ts" }),
      file("c.ts", { status: "R", previousPath: "old-c.ts", advanced: { kind: "sparse", message: "Sparse" } }),
    ];
    render(<ChangedFileList files={rows} view={FileListView.Path} activePath={null} onSelect={() => {}} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.style.height)).toEqual(["42px", "56px", "70px"]);
    expect(items.map((item) => item.querySelector("button")?.style.height)).toEqual(["42px", "56px", "70px"]);
  });

  it("path mode lists every file and fires onSelect with the path", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<ChangedFileList files={files} view={FileListView.Path} activePath={null} onSelect={onSelect} />);
    expect(screen.getByText("app.ts")).toBeInTheDocument();
    expect(screen.getByText("Foo.tsx")).toBeInTheDocument();
    expect(screen.getByText("README.md")).toBeInTheDocument();
    await user.click(screen.getByText("app.ts"));
    expect(onSelect).toHaveBeenCalledWith("src/app.ts");
  });

  it("tree mode groups files under directory headers and still selects a leaf", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<ChangedFileList files={files} view={FileListView.Tree} activePath={null} onSelect={onSelect} />);
    // `src` holds a direct file (app.ts) so it stays its own header, and `ui`
    // nests one level deeper.
    expect(screen.getByText("src")).toBeInTheDocument();
    expect(screen.getByText("ui")).toBeInTheDocument();
    expect(screen.getByText("Foo.tsx")).toBeInTheDocument();
    await user.click(screen.getByText("Foo.tsx"));
    expect(onSelect).toHaveBeenCalledWith("src/ui/Foo.tsx");
  });

  it("collapses a directory's files when its header is clicked", async () => {
    const user = userEvent.setup();
    render(<ChangedFileList files={files} view={FileListView.Tree} activePath={null} onSelect={() => {}} />);
    expect(screen.getByText("Foo.tsx")).toBeInTheDocument();
    await user.click(screen.getByText("ui"));
    expect(screen.queryByText("Foo.tsx")).not.toBeInTheDocument();
  });

  it("keeps every folder open while a filter forces the tree open", async () => {
    const user = userEvent.setup();
    render(
      <ChangedFileList files={files} view={FileListView.Tree} activePath={null} onSelect={() => {}} forceExpanded />,
    );
    await user.click(screen.getByText("ui"));
    expect(screen.getByText("Foo.tsx")).toBeInTheDocument();
  });

  it("fires onDirContextMenu with the folder's full path on right-click", () => {
    const onDirContextMenu = vi.fn();
    render(
      <ChangedFileList
        files={files}
        view={FileListView.Tree}
        activePath={null}
        onSelect={() => {}}
        onDirContextMenu={onDirContextMenu}
      />,
    );
    // `ui` nests under `src`, so its header carries the full repo-relative path.
    fireEvent.contextMenu(screen.getByText("ui"));
    expect(onDirContextMenu).toHaveBeenCalledTimes(1);
    expect(onDirContextMenu.mock.calls[0][0]).toBe("src/ui");
  });

  it("fires onContextMenu with the file's full path on right-click in tree mode", () => {
    const onContextMenu = vi.fn();
    render(
      <ChangedFileList
        files={files}
        view={FileListView.Tree}
        activePath={null}
        onSelect={() => {}}
        onContextMenu={onContextMenu}
      />,
    );
    fireEvent.contextMenu(screen.getByText("Foo.tsx"));
    expect(onContextMenu.mock.calls.map(([path]) => path)).toEqual(["src/ui/Foo.tsx"]);
  });

  it("renders a per-file stage action in tree mode and fires it without selecting", async () => {
    const onSelect = vi.fn();
    const onAction = vi.fn();
    const user = userEvent.setup();
    render(
      <ChangedFileList
        files={[file("src/app.ts")]}
        view={FileListView.Tree}
        activePath={null}
        compact={false}
        onSelect={onSelect}
        rowAction={() => ({ tone: "stage", onAction })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Stage" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders a folder roll-up action that fires with every path under the directory", async () => {
    const onDir = vi.fn();
    const user = userEvent.setup();
    render(
      <ChangedFileList
        files={[file("src/ui/Bar.tsx"), file("src/ui/Foo.tsx")]}
        view={FileListView.Tree}
        activePath={null}
        compact={false}
        onSelect={() => {}}
        dirAction={(paths) => ({ tone: "unstage", onAction: () => onDir(paths) })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Unstage" }));
    expect(onDir).toHaveBeenCalledWith(["src/ui/Bar.tsx", "src/ui/Foo.tsx"]);
  });

  describe("large lists", () => {
    // 5,000 files across 500 folders, like an unignored build directory.
    const many = Array.from({ length: 5000 }, (_, i) =>
      file(`target/d${String(Math.floor(i / 10)).padStart(3, "0")}/f${String(i).padStart(4, "0")}.o`),
    );

    it.each([FileListView.Path, FileListView.Tree])("mounts only a window of rows in %s view", (view) => {
      const { container } = render(
        <ChangedFileList files={many} view={view} activePath={null} onSelect={() => {}} />,
      );
      const mounted = container.querySelectorAll("[data-index]").length;
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThan(100);
    });

    it("follows content added above it inside a scrolling parent", async () => {
      const { container, unmount } = render(
        <div data-testid="scroller" style={{ overflowY: "auto", height: 400 }}>
          <ChangedFileList files={many} view={FileListView.Tree} activePath={null} onSelect={() => {}} />
        </div>,
      );
      const scroller = screen.getByTestId("scroller");
      // A sibling inserted above the list (like the filter field opening).
      scroller.prepend(document.createElement("div"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      // happy-dom gives the scroller no height, so no row is in view; the list
      // still reserves every row's height so the scrollbar stays true.
      const list = container.querySelector<HTMLElement>("[tabindex='-1']")!;
      expect(parseFloat(list.style.height)).toBeGreaterThan(5000 * 26);
      unmount();
    });

    it("selects the next file past the mounted window", () => {
      const onSelect = vi.fn();
      const { container } = render(
        <ChangedFileList files={many} view={FileListView.Path} activePath={many[199]!.path} onSelect={onSelect} />,
      );
      expect(screen.queryByText("f0200.o")).not.toBeInTheDocument();
      fireEvent.keyDown(container.firstElementChild as HTMLElement, { key: "ArrowDown" });
      expect(onSelect).toHaveBeenLastCalledWith(many[200]!.path);
    });
  });

  describe("arrow-key navigation (GL-346)", () => {
    const list = (view: FileListView, activePath: string | null, onSelect: () => void) =>
      render(
        <ChangedFileList files={files} view={view} activePath={activePath} onSelect={onSelect} />,
      ).container.firstElementChild as HTMLElement;

    it("moves down and up one file in path mode", () => {
      const onSelect = vi.fn();
      const container = list(FileListView.Path, "src/app.ts", onSelect);

      fireEvent.keyDown(container, { key: "ArrowDown" });
      expect(onSelect).toHaveBeenLastCalledWith("src/ui/Bar.tsx");

      fireEvent.keyDown(container, { key: "ArrowUp" });
      expect(onSelect).toHaveBeenLastCalledWith("README.md");
    });

    it("walks files in tree mode, skipping directory headers", () => {
      const onSelect = vi.fn();
      // Tree order puts directories before files (commitTree), so the rows read
      // src/ui/Bar.tsx, src/ui/Foo.tsx, src/app.ts, README.md.
      const container = list(FileListView.Tree, "src/ui/Foo.tsx", onSelect);

      // Leaving the `ui` group steps straight to the next file, not onto the
      // `src` header row.
      fireEvent.keyDown(container, { key: "ArrowDown" });

      expect(onSelect).toHaveBeenLastCalledWith("src/app.ts");
    });

    it("skips files hidden inside a collapsed directory", async () => {
      const onSelect = vi.fn();
      const user = userEvent.setup();
      const { container } = render(
        <ChangedFileList files={files} view={FileListView.Tree} activePath={null} onSelect={onSelect} />,
      );
      // Collapse `ui`, hiding Bar.tsx and Foo.tsx; navigation must not land there.
      await user.click(screen.getByText("ui"));

      fireEvent.keyDown(container.firstElementChild as HTMLElement, { key: "ArrowDown" });

      expect(onSelect).toHaveBeenLastCalledWith("src/app.ts");
    });

    it("enters the list from the near end when nothing is active", () => {
      const onSelect = vi.fn();
      const container = list(FileListView.Path, null, onSelect);

      fireEvent.keyDown(container, { key: "ArrowUp" });

      expect(onSelect).toHaveBeenLastCalledWith("src/ui/Foo.tsx");
    });

    it("stops at the ends and leaves other keys alone", () => {
      const onSelect = vi.fn();
      const container = list(FileListView.Path, "README.md", onSelect);

      fireEvent.keyDown(container, { key: "ArrowUp" });
      expect(onSelect).not.toHaveBeenCalled();

      fireEvent.keyDown(container, { key: "ArrowLeft" });
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("keeps focus on the list so no clipped focus ring appears on the row", () => {
      const container = list(FileListView.Path, "README.md", vi.fn());
      container.focus();

      fireEvent.keyDown(container, { key: "ArrowDown" });

      expect(document.activeElement).toBe(container);
    });

    it("leaves modifier-bearing arrow chords alone so global shortcuts can run", () => {
      const onSelect = vi.fn();
      const container = list(FileListView.Path, "README.md", onSelect);

      expect(fireEvent.keyDown(container, { code: "ArrowDown", key: "ArrowDown", ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(container, { code: "ArrowDown", key: "ArrowDown", metaKey: true })).toBe(true);
      expect(fireEvent.keyDown(container, { code: "ArrowDown", key: "ArrowDown", altKey: true })).toBe(true);
      expect(fireEvent.keyDown(container, { code: "ArrowDown", key: "ArrowDown", shiftKey: true })).toBe(true);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("navigates with keypad Up/Down when Num Lock is off and ignores numeric Numpad8/Numpad2 when Num Lock is on", () => {
      const onSelect = vi.fn();
      const container = list(FileListView.Path, "src/app.ts", onSelect);

      // Num Lock off: Numpad8 reports ArrowUp and Numpad2 reports ArrowDown.
      expect(fireEvent.keyDown(container, { code: "Numpad2", key: "ArrowDown" })).toBe(false);
      expect(onSelect).toHaveBeenLastCalledWith("src/ui/Bar.tsx");

      expect(fireEvent.keyDown(container, { code: "Numpad8", key: "ArrowUp" })).toBe(false);
      expect(onSelect).toHaveBeenLastCalledWith("README.md");

      // Num Lock on: Numpad8/Numpad2 report "8"/"2" and are left alone for global bindings.
      onSelect.mockClear();
      expect(fireEvent.keyDown(container, { code: "Numpad2", key: "2" })).toBe(true);
      expect(fireEvent.keyDown(container, { code: "Numpad8", key: "8" })).toBe(true);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("advances from cursorPath even when activePath is null (e.g. behind an overlay)", () => {
      const onSelect = vi.fn();
      const { container } = render(
        <ChangedFileList
          files={files}
          view={FileListView.Path}
          activePath={null}
          cursorPath="src/app.ts"
          onSelect={onSelect}
        />,
      );
      expect(screen.getByRole("button", { name: /app\.ts/ })).not.toHaveAttribute("aria-current");
      fireEvent.keyDown(container.firstElementChild as HTMLElement, { key: "ArrowDown" });
      expect(onSelect).toHaveBeenLastCalledWith("src/ui/Bar.tsx");
    });
  });
});
