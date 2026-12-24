import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { fileViewEditBlockedReason, isFileViewEditable } from "@/store/fileViewState";
import type { FileViewState } from "./types";

const view = {
  path: "README.md",
  loading: false,
  error: null,
  content: { text: "hello\n", binary: false, truncated: false, expectedState: "s1", size: 6 },
} as unknown as FileViewState;

describe("editing files of a remote repository", () => {
  it("a local text file is editable", () => {
    expect(isFileViewEditable(view, "/repo")).toBe(true);
    expect(fileViewEditBlockedReason(view, "/repo")).toBeNull();
  });

  it("a file in a repository opened over SSH opens read-only, with the reason", () => {
    expect(isFileViewEditable(view, "ssh://devbox/srv/app")).toBe(false);
    expect(fileViewEditBlockedReason(view, "ssh://devbox/srv/app")).toBe(
      "Files in a remote repository open read-only",
    );
  });

  it("a commit view never reports an edit-blocked reason on SSH or mixed line endings", () => {
    const commitView = {
      ...view,
      oid: "abc1234",
      content: { ...view.content!, text: "one\r\ntwo\n" },
    } as unknown as FileViewState;
    expect(isFileViewEditable(commitView, "ssh://devbox/srv/app")).toBe(false);
    expect(fileViewEditBlockedReason(commitView, "ssh://devbox/srv/app")).toBeNull();
    expect(fileViewEditBlockedReason(commitView, "/repo")).toBeNull();
  });
});
