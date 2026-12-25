import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { ForcePushPreview } from "@/lib/api";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { ConfirmDialog } from "@/components/chrome/overlays/dialogs/ConfirmDialog";
import { confirmLeasedForcePush } from "./forcePushConfirm";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const PREVIEW: ForcePushPreview = {
  summary: "Force-push feature to origin/feature",
  details: ["1 commit to push"],
  warnings: [],
  expectedOid: "abc1234",
  remote: "origin",
  destinationRef: "refs/heads/feature",
  destinationOid: "def5678",
  pushEndpointToken: "https://github.com/o/r.git",
};

beforeEach(() => {
  resetToDefaultLocale();
  invokeMock.mockReset();
  useRepo.setState({
    summary: {
      path: "/repo",
      workdir: "/repo",
      headBranch: "feature",
      headOid: "abc1234",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
  });
  useUi.setState({ confirm: null });
});

afterEach(() => {
  resetToDefaultLocale();
});

describe("confirmLeasedForcePush localization", () => {
  it("resolves copy in the active language when switched while the preview is pending and while open", async () => {
    const pendingPreview = deferred<ForcePushPreview>();
    invokeMock.mockReturnValueOnce(pendingPreview.promise);

    render(<ConfirmDialog />);

    confirmLeasedForcePush({
      requestConfirm: useUi.getState().requestConfirm,
      repoPath: "/repo",
      branch: "feature",
      forcePush: vi.fn().mockResolvedValue("ok"),
      run: vi.fn(),
    });

    // Switch language while the async preview IPC is still in flight.
    await act(async () => {
      await applyLocale("zh-CN");
    });

    await act(async () => {
      pendingPreview.resolve(PREVIEW);
      await pendingPreview.promise;
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "强制推送 feature？" })).toBeInTheDocument();
    });
    expect(
      screen.getByText(/如果远程目标引用与预览时的状态不一致，推送将中止/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "强制推送" })).toBeInTheDocument();

    // Switching language while the confirmation dialog is already open updates it live.
    await act(async () => {
      await applyLocale("en");
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Force-push feature?" })).toBeInTheDocument();
    });
    expect(
      screen.getByText(/aborts if the remote moved since this preview/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Force push" })).toBeInTheDocument();
  });
});
