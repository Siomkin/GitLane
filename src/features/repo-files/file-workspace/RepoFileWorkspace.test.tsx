import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveText } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { isFileViewDirty } from "@/store/fileViewState";
import { RepoFileWorkspace } from "./RepoFileWorkspace";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const SUMMARY = { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false };
const FILE_STATE_1 = "repo-file:v1:test-state-1";
const FILE_STATE_2 = "repo-file:v1:test-state-2";

beforeEach(() => {
  invokeMock.mockReset();
  useRepo.setState({ summary: null, fileView: null });
  useUi.setState({ confirm: null });
});

describe("RepoFileWorkspace — read-only", () => {
  it("renders the file's numbered lines and closes back to the previous view", () => {
    useRepo.setState({
      fileView: {
        path: "src/App.tsx",
        content: { text: "one\ntwo", size: 7, truncated: false, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("src/App.tsx")).toBeInTheDocument();
    expect(screen.getByText("one")).toBeInTheDocument();
    expect(screen.getByText("2 lines · 7 B")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close file" }));
    expect(useRepo.getState().fileView).toBeNull();
  });

  it("shows the binary notice and offers no Edit", () => {
    useRepo.setState({
      fileView: { path: "logo.png", content: { size: 2048, truncated: false, binary: true }, loading: false, error: null },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("Binary file — no text preview.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("flags a truncated read as read-only with no Edit", () => {
    useRepo.setState({
      fileView: {
        path: "big.txt",
        content: { text: "x".repeat(10), size: 4096, truncated: true, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText(/Large file — showing the first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("keeps valid-looking text display-only when Rust withheld its state lease", () => {
    useRepo.setState({
      fileView: {
        path: "lossy.txt",
        content: { text: "looks readable", size: 14, truncated: false, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("looks")).toBeInTheDocument();
    expect(screen.getByText("readable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("a commit view (issue #714) shows the commit mark, is read-only, and never edits", () => {
    // Even a full state lease (as if from a worktree read) must not make an
    // immutable commit view editable.
    useRepo.setState({
      fileView: {
        path: "src/App.tsx",
        oid: "abc1234def5678",
        content: { text: "one\ntwo", size: 7, truncated: false, binary: false, expectedState: FILE_STATE_1 },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("src/App.tsx")).toBeInTheDocument();
    expect(screen.getByText("abc1234")).toBeInTheDocument();
    expect(screen.getByTitle("This file's content at commit abc1234 — read-only.")).toBeInTheDocument();
    expect(screen.getByText("one")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    // Uncommitted-change gutter is meaningless here — no baseline was fetched.
    expect(useRepo.getState().fileView?.baseline).toBeUndefined();
  });

  it("a commit view hides the Edit button even for mixed line endings or remote repos", () => {
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app" },
      fileView: {
        path: "mixed.txt",
        oid: "abc1234def5678",
        content: { text: "one\r\ntwo\n", size: 9, truncated: false, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("abc1234")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("renders a no-preview card when an oversized blob returns no text", () => {
    useRepo.setState({
      fileView: {
        path: "assets/weights.bin",
        oid: "abc1234def5678",
        content: { size: 48 * 1024 * 1024, truncated: true, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByText("File too large to preview.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("offers a retry on a read failure", async () => {
    useRepo.setState({
      summary: SUMMARY,
      fileView: { path: "gone.ts", content: null, loading: false, error: "read failed" },
    });
    invokeMock.mockResolvedValue({ text: "back", size: 4, truncated: false, binary: false });
    render(<RepoFileWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(invokeMock).toHaveBeenCalledWith("repo_file_text", { path: "/r", file: "gone.ts", maxBytes: null });
    expect(await screen.findByText("back")).toBeInTheDocument();
  });
});

describe("RepoFileWorkspace — preview switcher", () => {
  it("shows Source/Preview only for markdown and renders the rendered form", async () => {
    useRepo.setState({
      fileView: {
        path: "README.md",
        content: { text: "# Title\n\nbody", size: 14, truncated: false, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.getByRole("button", { name: "Preview" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    // The Markdown renderer turns "# Title" into a heading.
    expect(await screen.findByRole("heading", { name: "Title" })).toBeInTheDocument();
  });

  it("has no preview switcher for a plain source file", () => {
    useRepo.setState({
      fileView: {
        path: "src/App.tsx",
        content: { text: "code", size: 4, truncated: false, binary: false },
        loading: false,
        error: null,
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });
});

describe("RepoFileWorkspace — editing", () => {
  const openEditable = () =>
    useRepo.setState({
      summary: SUMMARY,
      fileView: {
        path: "src/a.ts",
        content: {
          text: "const x = 1\n",
          size: 12,
          truncated: false,
          binary: false,
          expectedState: FILE_STATE_1,
        },
        loading: false,
        error: null,
      },
    });

  it("edits and saves, passing and advancing the exact-state lease", async () => {
    openEditable();
    invokeMock.mockResolvedValue({ size: 16, expectedState: FILE_STATE_2 });
    render(<RepoFileWorkspace />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByRole("textbox", { name: "File contents" });
    // Save is disabled until the buffer diverges.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    fireEvent.change(textarea, { target: { value: "const x = 100\n" } });
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("write_repo_file", {
        path: "/r",
        file: "src/a.ts",
        content: "const x = 100\n",
        expectedSize: 12,
        expectedState: FILE_STATE_1,
      }),
    );
    // After the save the draft is the clean baseline again → dirty clears.
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(useRepo.getState().fileView?.content?.text).toBe("const x = 100\n");
    expect(useRepo.getState().fileView?.content?.size).toBe(16);
    expect(useRepo.getState().fileView?.content?.expectedState).toBe(FILE_STATE_2);
    expect(useRepo.getState().fileView?.edit?.baseExpectedState).toBe(FILE_STATE_2);
  });

  it("uses the returned lease for a sequential save", async () => {
    openEditable();
    let saves = 0;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_head_text") return Promise.resolve(null);
      if (cmd === "write_repo_file") {
        saves++;
        return Promise.resolve(
          saves === 1
            ? { size: 12, expectedState: FILE_STATE_2 }
            : { size: 12, expectedState: "repo-file:v1:test-state-3" },
        );
      }
      return Promise.resolve(undefined);
    });
    useRepo.getState().beginFileEdit();
    useRepo.getState().updateFileDraft("const x = 2\n");
    await useRepo.getState().saveFileEdit();
    useRepo.getState().updateFileDraft("const x = 3\n");
    await useRepo.getState().saveFileEdit();

    expect(invokeMock).toHaveBeenLastCalledWith("write_repo_file", {
      path: "/r",
      file: "src/a.ts",
      content: "const x = 3\n",
      expectedSize: 12,
      expectedState: FILE_STATE_2,
    });
  });

  it("keeps the dirty draft and surfaces the error when the lease is stale", async () => {
    openEditable();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_head_text") return Promise.resolve(null);
      if (cmd === "write_repo_file") return Promise.reject(new Error("file changed on disk; reload before saving"));
      return Promise.resolve(undefined);
    });
    useRepo.getState().beginFileEdit();
    useRepo.getState().updateFileDraft("precious local draft\n");
    await useRepo.getState().saveFileEdit();

    expect(useRepo.getState().fileView?.edit?.draft).toBe("precious local draft\n");
    expect(useRepo.getState().fileView?.content?.text).toBe("const x = 1\n");
    expect(useRepo.getState().fileView?.edit?.saving).toBe(false);
    expect(useRepo.getState().fileView?.edit?.error).toContain("file changed on disk");
  });

  it("confirms before closing with unsaved changes", () => {
    openEditable();
    render(<RepoFileWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "File contents" }), { target: { value: "dirty" } });

    fireEvent.click(screen.getByRole("button", { name: "Close file" }));
    // A confirm is requested rather than closing immediately.
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Discard unsaved changes?");
    expect(useRepo.getState().fileView).not.toBeNull();
  });

  it("the close/Done discard confirm re-checks saving (⌘S after the dialog opens blocks it)", () => {
    openEditable();
    render(<RepoFileWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "File contents" }), { target: { value: "dirty" } });
    fireEvent.click(screen.getByRole("button", { name: "Close file" }));
    const confirm = useUi.getState().confirm;
    expect(resolveText(confirm!.title)).toBe("Discard unsaved changes?");
    // A save starts (via ⌘S) after the dialog is open.
    useRepo.setState((s) => ({ fileView: { ...s.fileView!, edit: { ...s.fileView!.edit!, saving: true } } }));
    confirm!.onConfirm();
    // The uncancellable write is committing, so the file stays open.
    expect(useRepo.getState().fileView).not.toBeNull();
  });

  it("freezes the textarea while a save is in flight", async () => {
    openEditable();
    let resolveWrite!: (result: { size: number; expectedState: string }) => void;
    // Command-aware: the baseline read fired by entering edit must not consume
    // the write's one-shot mock.
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_head_text") return Promise.resolve(null);
      if (cmd === "write_repo_file") return new Promise((r) => (resolveWrite = r));
      return Promise.resolve(undefined);
    });
    render(<RepoFileWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByRole("textbox", { name: "File contents" }) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "const x = 2\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // While saving the buffer is read-only so keystrokes can't outrace the write,
    // and Done/Close are frozen so a discard can't claim the edits were dropped
    // while the write actually commits.
    await waitFor(() => expect(textarea).toHaveAttribute("readonly"));
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close file" })).toBeDisabled();
    resolveWrite({ size: 11, expectedState: FILE_STATE_2 });
    await waitFor(() => expect(textarea).not.toHaveAttribute("readonly"));
  });

  it("shows the overview ruler when the buffer differs from the committed baseline", () => {
    useRepo.setState({
      summary: SUMMARY,
      fileView: {
        path: "src/a.ts",
        content: { text: "a\nb\nc\n", size: 6, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: {
          draft: "a\nB!\nc\n",
          baseSize: 6,
          baseExpectedState: FILE_STATE_1,
          saving: false,
          error: null,
        },
        baseline: "a\nb\nc\n",
      },
    });
    render(<RepoFileWorkspace />);
    // The modified line 2 surfaces on the far-right change ruler.
    expect(screen.getByTitle("Uncommitted changes — click to jump")).toBeInTheDocument();
  });

  it("shows no ruler when the buffer matches the baseline", () => {
    useRepo.setState({
      summary: SUMMARY,
      fileView: {
        path: "src/a.ts",
        content: { text: "a\nb\n", size: 4, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: {
          draft: "a\nb\n",
          baseSize: 4,
          baseExpectedState: FILE_STATE_1,
          saving: false,
          error: null,
        },
        baseline: "a\nb\n",
      },
    });
    render(<RepoFileWorkspace />);
    expect(screen.queryByTitle("Uncommitted changes — click to jump")).toBeNull();
  });

  it("reverts the draft back to the saved text", () => {
    openEditable();
    render(<RepoFileWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const textarea = screen.getByRole("textbox", { name: "File contents" }) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "changed" } });
    expect(screen.getByRole("button", { name: "Revert" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(textarea.value).toBe("const x = 1\n");
  });
});

describe("RepoFileWorkspace — line endings", () => {
  const open = (text: string) =>
    useRepo.setState({
      summary: SUMMARY,
      fileView: {
        path: "win.txt",
        content: { text, size: text.length, truncated: false, binary: false, expectedState: FILE_STATE_1 },
        loading: false,
        error: null,
      },
    });

  it("edits a CRLF file as LF and writes it back with CR LF on every line", async () => {
    open("a\r\nb\r\n");
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "write_repo_file" ? Promise.resolve({ size: 11, expectedState: FILE_STATE_2 }) : Promise.resolve(null),
    );
    useRepo.getState().beginFileEdit();
    expect(useRepo.getState().fileView?.edit?.draft).toBe("a\nb\n");
    expect(isFileViewDirty(useRepo.getState().fileView)).toBe(false);

    useRepo.getState().updateFileDraft("a\nnew\nb\n");
    await useRepo.getState().saveFileEdit();
    expect(invokeMock).toHaveBeenCalledWith(
      "write_repo_file",
      expect.objectContaining({ content: "a\r\nnew\r\nb\r\n" }),
    );
    expect(isFileViewDirty(useRepo.getState().fileView)).toBe(false);
  });

  it("keeps a mixed-ending file read-only and says why", () => {
    open("a\r\nb\n");
    render(<RepoFileWorkspace />);
    const editButton = screen.getByRole("button", { name: "Edit" });
    expect(editButton).toBeDisabled();
    expect(editButton).toHaveAttribute("title", expect.stringMatching(/mixes line endings/));
    useRepo.getState().beginFileEdit();
    expect(useRepo.getState().fileView?.edit).toBeFalsy();
  });
});

describe("RepoFileWorkspace — Escape to close", () => {
  it("closes a read-only file on Escape, but stands down while editing", () => {
    useRepo.setState({
      fileView: {
        path: "src/app.ts",
        loading: false,
        error: null,
        content: { text: "hello\n", size: 6, binary: false, truncated: false, expectedState: FILE_STATE_1 },
      },
    });
    render(<RepoFileWorkspace />);

    // Enter edit mode: Esc must not drop the edit session.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(useRepo.getState().fileView?.edit).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(useRepo.getState().fileView).not.toBeNull();

    // Leave edit mode (Done): now read-only, so Esc closes the file view.
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(useRepo.getState().fileView?.edit).toBeFalsy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(useRepo.getState().fileView).toBeNull();
  });
});
