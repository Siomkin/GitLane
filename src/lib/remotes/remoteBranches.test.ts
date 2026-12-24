import { describe, expect, it } from "vitest";
import type { BranchInfo } from "@/lib/api";
import { remoteTrackingCheckoutCandidate } from "./remoteBranches";

const branch = (over: Partial<BranchInfo>): BranchInfo => ({
  name: "main",
  kind: "local",
  target: null,
  isHead: false,
  upstream: null,
  remote: null,
  ...over,
});

describe("remoteTrackingCheckoutCandidate", () => {
  it("returns the remote and local branch name for a remote-only ref", () => {
    expect(
      remoteTrackingCheckoutCandidate("origin/feature", [
        branch({ name: "origin/feature", kind: "remote", remote: "origin" }),
      ]),
    ).toEqual({ remote: "origin", branch: "feature" });
  });

  it("handles slash-containing remote names by using backend attribution", () => {
    expect(
      remoteTrackingCheckoutCandidate("team/origin/feature/a", [
        branch({ name: "team/origin/feature/a", kind: "remote", remote: "team/origin" }),
      ]),
    ).toEqual({ remote: "team/origin", branch: "feature/a" });
  });

  it("still offers the remote-tracking checkout when the local branch already exists", () => {
    expect(
      remoteTrackingCheckoutCandidate("origin/feature", [
        branch({ name: "feature", kind: "local" }),
        branch({ name: "origin/feature", kind: "remote", remote: "origin" }),
      ]),
    ).toEqual({ remote: "origin", branch: "feature" });
  });

  it("splits unconfigured git-svn remote refs on the first slash", () => {
    expect(
      remoteTrackingCheckoutCandidate("origin/release", [
        branch({ name: "origin/release", kind: "remote", remote: null }),
      ]),
    ).toEqual({ remote: "origin", branch: "release" });
  });

  it("preserves nested branch paths for unconfigured remote refs", () => {
    expect(
      remoteTrackingCheckoutCandidate("origin/feat/x", [
        branch({ name: "origin/feat/x", kind: "remote", remote: null }),
      ]),
    ).toEqual({ remote: "origin", branch: "feat/x" });
  });

  it("resolves single-segment remote refs with an empty remote prefix", () => {
    expect(
      remoteTrackingCheckoutCandidate("git-svn", [
        branch({ name: "git-svn", kind: "remote", remote: null }),
      ]),
    ).toEqual({ remote: "", branch: "git-svn" });
  });

  it("returns null when the ref is not present as a remote branch", () => {
    expect(
      remoteTrackingCheckoutCandidate("origin/release", [
        branch({ name: "origin/release", kind: "local", remote: null }),
      ]),
    ).toBeNull();
  });
});
