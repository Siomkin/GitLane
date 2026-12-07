import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { applyLocale, resetToDefaultLocale } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { ConfirmDialog } from "@/components/chrome/overlays/dialogs/ConfirmDialog";
import { confirmRebase } from "./rebaseConfirm";
import { buildRemoveWorktreeConfirm } from "./removeWorktreeConfirm";
import { TagContextMenu } from "./TagContextMenu";

beforeEach(() => {
  resetToDefaultLocale();
  invokeMock.mockReset();
  useUi.setState({ confirm: null, menu: null });
  useRepo.setState({
    remotes: [{ name: "origin", fetchUrl: "https://github.com/o/r.git", pushUrl: "https://github.com/o/r.git", isDefault: true }],
    deleteTag: vi.fn().mockResolvedValue("ok"),
  });
});

afterEach(() => {
  resetToDefaultLocale();
});

describe("open confirmation dialog live localization", () => {
  it("updates confirmRebase title, message, facts, and button when language switches while open", async () => {
    render(<ConfirmDialog />);

    act(() => {
      confirmRebase({
        source: "feature",
        onto: "main",
        needsCheckout: true,
        requestConfirm: useUi.getState().requestConfirm,
        proceed: vi.fn(),
      });
    });

    expect(screen.getByRole("dialog", { name: "Rebase branch?" })).toBeInTheDocument();
    expect(screen.getByText(/rewrites history/i)).toBeInTheDocument();
    expect(screen.getByText("1. Check out")).toBeInTheDocument();
    expect(screen.getByText("2. Replay its commits onto")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check out and rebase" })).toBeInTheDocument();

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "变基分支？" })).toBeInTheDocument();
    });
    expect(screen.getByText(/此操作会重写历史/)).toBeInTheDocument();
    expect(screen.getByText("1. 切换分支")).toBeInTheDocument();
    expect(screen.getByText("2. 将其提交重放到")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "切换并变基" })).toBeInTheDocument();

    await act(async () => {
      await applyLocale("en");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Rebase branch?" })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Check out and rebase" })).toBeInTheDocument();
  });

  it("updates TagContextMenu local and remote delete confirmations when language switches while open", async () => {
    useUi.setState({
      menu: { kind: MenuKind.Tag, state: { x: 10, y: 10, name: "v1.0.0", sha: "abc1234", refOid: "def5678" } },
    });
    render(
      <>
        <TagContextMenu />
        <ConfirmDialog />
      </>,
    );

    fireEvent.click(screen.getByRole("menuitem", { name: "Danger zone" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete local tag" }));

    expect(screen.getByRole("dialog", { name: "Delete tag v1.0.0?" })).toBeInTheDocument();
    expect(screen.getByText(/Only the local tag ref is removed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete local tag" })).toBeInTheDocument();

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "删除标签 v1.0.0？" })).toBeInTheDocument();
    });
    expect(screen.getByText(/仅移除本地标签引用/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除本地标签" })).toBeInTheDocument();

    // Now test the everywhere confirmation opened while in zh-CN and switched back to en.
    act(() => {
      useUi.setState({
        confirm: null,
        menu: { kind: MenuKind.Tag, state: { x: 10, y: 10, name: "v1.0.0", sha: "abc1234", refOid: "def5678" } },
      });
    });

    fireEvent.click(screen.getByRole("menuitem", { name: "危险操作" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "从本地和 origin 删除" }));

    expect(screen.getByRole("dialog", { name: "彻底删除标签 v1.0.0？" })).toBeInTheDocument();
    expect(screen.getByText(/将先在 origin 删除该标签/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "从本地和 origin 删除" })).toBeInTheDocument();

    await act(async () => {
      await applyLocale("en");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Delete tag v1.0.0 everywhere?" })).toBeInTheDocument();
    });
    expect(screen.getByText(/The tag is deleted on origin and then locally/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete from local and origin" })).toBeInTheDocument();
  });

  it("updates nested localized params, details, and warnings in ConfirmDialog when language switches", async () => {
    render(<ConfirmDialog />);

    const req = buildRemoveWorktreeConfirm({
      name: "repo-feat",
      path: "/work/repo-feat",
      branch: "feat",
      head: null,
      locked: true,
      dirty: { modified: 2, untracked: 1, ignored: 3 },
    });

    act(() => {
      useUi.getState().requestConfirm({
        ...req,
        danger: true,
        onConfirm: vi.fn(),
      });
    });

    expect(screen.getByRole("dialog", { name: "Remove worktree repo-feat?" })).toBeInTheDocument();
    expect(screen.getByText(/2 modified files and 1 untracked file/)).toBeInTheDocument();
    expect(screen.getByText(/3 ignored entries/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove and discard changes" })).toBeInTheDocument();

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "移除工作树 repo-feat？" })).toBeInTheDocument();
    });
    expect(screen.getByText(/2 个已修改文件和 1 个未跟踪文件/)).toBeInTheDocument();
    expect(screen.getByText(/3 个已忽略条目/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "移除并放弃更改" })).toBeInTheDocument();
  });

  it("localizes backend-supplied destructive preview details and warnings in ConfirmDialog", async () => {
    render(<ConfirmDialog />);

    act(() => {
      useUi.getState().requestConfirm({
        title: "Discard all changes?",
        details: ["Files that will be reset or removed:", " M src/App.tsx", "… and 3 more"],
        warnings: [
          "Tracked edits may be recoverable only if they were previously committed or stashed.",
          "Untracked files Git can remove are not recoverable from the reflog; empty directories are preserved.",
        ],
        danger: true,
        onConfirm: vi.fn(),
      });
    });

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByText("将被重置或移除的文件")).toBeInTheDocument();
    });
    expect(screen.getByText("src/App.tsx")).toBeInTheDocument();
    expect(screen.getByText("… 另有 3 项")).toBeInTheDocument();
    expect(
      screen.getByText("已跟踪文件的修改仅在之前已提交或已储藏时才可能恢复。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Git 移除的未跟踪文件无法从 reflog 恢复；空目录将被保留。"),
    ).toBeInTheDocument();
  });
});
