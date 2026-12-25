import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { useMergeConflictPreview } from "./useMergeConflictPreview";

const preview = (theirsOid: string) => ({
  available: true,
  oursOid: "ours",
  theirsOid,
  behindCount: 1,
  conflicts: [],
  truncated: false,
});

beforeEach(() => invokeMock.mockReset());

describe("useMergeConflictPreview", () => {
  it("ignores an answer for a pair that is no longer asked about", async () => {
    const answers = new Map<string, (value: unknown) => void>();
    invokeMock.mockImplementation(
      (cmd: string, args: { theirs: string }) =>
        cmd === "preview_merge_conflicts"
          ? new Promise((resolve) => answers.set(args.theirs, resolve))
          : Promise.resolve(),
    );
    const { result, rerender } = renderHook(
      ({ theirs }) => useMergeConflictPreview("/repo", "ours", theirs),
      { initialProps: { theirs: "first" } },
    );
    await waitFor(() => expect(answers.has("first")).toBe(true));
    rerender({ theirs: "second" });
    await waitFor(() => expect(answers.has("second")).toBe(true));

    await act(async () => answers.get("second")!(preview("second")));
    await act(async () => answers.get("first")!(preview("first")));
    expect(result.current?.theirsOid).toBe("second");

    rerender({ theirs: "third" });
    expect(result.current).toBeNull();
  });

  it("stays silent on a failed read and asks nothing without both sides", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "preview_merge_conflicts" ? Promise.reject(new Error("boom")) : Promise.resolve(),
    );
    const { result, rerender } = renderHook(
      ({ theirs }: { theirs: string | null }) => useMergeConflictPreview("/repo", "ours", theirs),
      { initialProps: { theirs: null as string | null } },
    );
    const asked = () => invokeMock.mock.calls.filter(([cmd]) => cmd === "preview_merge_conflicts").length;
    expect(asked()).toBe(0);
    rerender({ theirs: "x" });
    await waitFor(() => expect(asked()).toBe(1));
    await act(async () => {});
    expect(result.current).toBeNull();
  });
});
