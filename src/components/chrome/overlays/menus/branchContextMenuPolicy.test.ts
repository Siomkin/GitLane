import { describe, expect, it } from "vitest";
import { BranchKind, type BranchInfo, type RemoteInfo, type WorktreeInfo } from "@/lib/api";
import {
  deriveBranchContextMenuPolicy,
  MAIN_WORKTREE_DELETE_DISABLED_REASON,
} from "./branchContextMenuPolicy";

const remote = (name: string, repo: string, over: Partial<RemoteInfo> = {}): RemoteInfo => ({
  name,
  fetchUrl: `https://${repo}.git`,
  pushUrl: `https://${repo}.git`,
  isDefault: name === "origin",
  webUrl: `https://${repo}`,
  ...over,
});
const origin = remote("origin", "github.com/o/r");

const localBranch = (name: string, target = `${name}-oid`): BranchInfo => ({
  name,
  kind: BranchKind.Local,
  target,
  isHead: false,
  upstream: null,
  remote: null,
});

const remoteBranch = (
  name: string,
  remote = "origin",
  target = `${name}-oid`,
): BranchInfo => ({
  name,
  kind: BranchKind.Remote,
  target,
  isHead: false,
  upstream: null,
  remote,
});

const worktree = (over: Partial<WorktreeInfo> = {}): WorktreeInfo => ({
  name: "repo",
  path: "/work/repo",
  branch: "main",
  isMain: true,
  bare: false,
  prunable: false,
  locked: false,
  ...over,
});

const derive = (
  over: Partial<Parameters<typeof deriveBranchContextMenuPolicy>[0]> = {},
) =>
  deriveBranchContextMenuPolicy({
    branch: "feature",
    isCurrent: false,
    currentBranch: "main",
    branches: [localBranch("main", "main-oid"), localBranch("feature", "feature-oid")],
    worktrees: [],
    remotes: [origin],
    workdir: "/work/repo",
    ...over,
  });

describe("deriveBranchContextMenuPolicy", () => {
  it("derives unique local ref, publish, sync, and plain-delete policy", () => {
    const feature = {
      ...localBranch("feature", "1234567890"),
      upstream: "origin/feature",
      sync: { status: "staleUpstream" as const, upstream: "origin/feature", ahead: 3, behind: 2 },
    };

    const policy = derive({ branches: [localBranch("main", "main-oid"), feature] });

    expect(policy).toMatchObject({
      info: feature,
      tip: "1234567890",
      tipShort: "1234567",
      targetOid: "1234567890",
      currentOid: "main-oid",
      upstream: "origin/feature",
      needsPublishPrompt: true,
      isLocal: true,
      isRemote: false,
      aheadBehind: "↑3 ↓2",
      localDeleteMode: "branch",
    });
  });

  it.each(["noUpstream", "staleUpstream"] as const)(
    "requires the publish flow for %s sync state",
    (status) => {
      const policy = derive({
        branches: [
          localBranch("main", "main-oid"),
          {
            ...localBranch("feature", "feature-oid"),
            sync: { status, upstream: null, ahead: 0, behind: 0 },
          },
        ],
      });

      expect(policy.needsPublishPrompt).toBe(true);
    },
  );

  it("requires the publish flow when up to date with a differently-named upstream", () => {
    const policy = derive({
      branch: "infra/deploy-bootstrap-seed",
      isCurrent: true,
      currentBranch: "infra/deploy-bootstrap-seed",
      branches: [
        {
          ...localBranch("infra/deploy-bootstrap-seed", "seed-oid"),
          isHead: true,
          upstream: "origin/develop",
          upstreamRemote: "origin",
          sync: { status: "upToDate", upstream: "origin/develop", ahead: 0, behind: 0 },
        },
        remoteBranch("origin/develop"),
      ],
    });

    expect(policy.needsPublishPrompt).toBe(true);
    expect(policy.canForcePush).toBe(false);
  });

  it.each(["ahead", "diverged"] as const)(
    "requires publish and hides force-push when %s against a differently-named upstream",
    (status) => {
      const policy = derive({
        branch: "feat/mcp",
        isCurrent: true,
        currentBranch: "feat/mcp",
        branches: [
          {
            ...localBranch("feat/mcp", "feat-oid"),
            isHead: true,
            upstream: "origin/develop",
            upstreamRemote: "origin",
            pushRemote: "origin",
            sync: { status, upstream: "origin/develop", ahead: 1, behind: status === "diverged" ? 1 : 0 },
          },
          remoteBranch("origin/develop"),
        ],
      });

      expect(policy.needsPublishPrompt).toBe(true);
      expect(policy.canForcePush).toBe(false);
    },
  );

  it("keeps ordinary push and force-push for a triangular fork branch", () => {
    const policy = derive({
      branch: "feat/mcp",
      isCurrent: true,
      currentBranch: "feat/mcp",
      branches: [
        {
          ...localBranch("feat/mcp", "feat-oid"),
          isHead: true,
          upstream: "upstream/develop",
          upstreamRemote: "upstream",
          pushRemote: "origin",
          sync: { status: "ahead", upstream: "upstream/develop", ahead: 1, behind: 0 },
        },
        remoteBranch("upstream/develop", "upstream"),
      ],
    });

    expect(policy.needsPublishPrompt).toBe(false);
    expect(policy.canForcePush).toBe(true);
  });

  it("rejects integration when the live HEAD moves onto the menu branch", () => {
    const policy = derive({
      // The menu-opening snapshot still says non-current, but currentBranch is live.
      isCurrent: false,
      currentBranch: "feature",
    });

    expect(policy.targetOid).toBe("feature-oid");
    expect(policy.currentOid).toBe("feature-oid");
    expect(policy.canIntegrateIntoCurrent).toBe(false);
  });

  it("fails kind-, oid-, and danger-policy closed for an ambiguous display name", () => {
    const policy = derive({
      branch: "origin/feature",
      branches: [
        localBranch("main", "main-oid"),
        localBranch("origin/feature", "local-oid"),
        remoteBranch("origin/feature", "origin", "remote-oid"),
      ],
    });

    expect(policy).toMatchObject({
      info: undefined,
      tip: null,
      targetOid: null,
      isLocal: false,
      isRemote: false,
      localDeleteMode: "none",
      remoteDeleteTarget: null,
      // Remote checkout also fails closed on a local/remote name collision so
      // right-clicking the local `origin/feature` cannot create or advance `feature`.
      remoteCheckout: null,
    });
  });

  it("derives remote checkout and slash-containing remote deletion targets", () => {
    const policy = derive({
      branch: "team/tools/feature",
      branches: [
        localBranch("main", "main-oid"),
        localBranch("feature", "local-feature-oid"),
        remoteBranch("team/tools/feature", "team/tools", "remote-feature-oid"),
      ],
    });

    expect(policy).toMatchObject({
      isLocal: false,
      isRemote: true,
      remoteCheckout: { remote: "team/tools", branch: "feature" },
      remoteCheckoutHasLocal: true,
      localDeleteMode: "none",
      remoteDeleteTarget: { remote: "team/tools", branch: "feature" },
    });
  });

  it("resolves the configured remote only from the ref's own remote", () => {
    const configured = (ref: BranchInfo, ...names: string[]) =>
      derive({ branch: ref.name, branches: [ref], remotes: names.map((name) => remote(name, "github.com/o/r")) }).configuredRemote;

    expect(configured(remoteBranch("team/tools/feature", "team/tools"), "team", "team/tools")).toBe("team/tools");
    // Not configured any more, or owned by no remote at all (git-svn).
    expect(configured(remoteBranch("gone/main", "gone"), "origin")).toBeNull();
    expect(configured({ ...remoteBranch("origin/trunk"), remote: null }, "origin")).toBeNull();
    expect(configured(localBranch("origin/local"), "origin")).toBeNull();
  });

  it("allows handoff and combined deletion for a valid linked-worktree owner", () => {
    const worktrees = [
      worktree(),
      worktree({
        name: "repo-feature",
        path: "/work/repo-feature",
        branch: "feature",
        isMain: false,
      }),
    ];

    const policy = derive({ worktrees });

    expect(policy.existingWorktree?.path).toBe("/work/repo-feature");
    expect(policy.handoffHere?.value).toBe("/work/repo");
    expect(policy).toMatchObject({
      canHandOff: true,
      canRemoveWorktree: true,
      worktreeCheckedOut: true,
      worktreeRef: "feature-oid",
      localDeleteMode: "branch-and-worktree",
    });
  });

  it("blocks main-worktree deletion with the exact reason and rejects prunable handoff", () => {
    const policy = derive({
      workdir: "/work/current",
      worktrees: [
        worktree({ path: "/work/repo", branch: "feature", prunable: true }),
        worktree({ name: "current", path: "/work/current", branch: "main", isMain: false }),
      ],
    });

    expect(policy).toMatchObject({
      handoffHere: null,
      canHandOff: false,
      canRemoveWorktree: false,
      localDeleteMode: "blocked-main-worktree",
    });
    expect(MAIN_WORKTREE_DELETE_DISABLED_REASON).toBe("Checked out in the main worktree.");
  });

  describe("forge link", () => {
    const published = (over: Partial<BranchInfo> = {}): BranchInfo => ({
      ...localBranch("feature", "feature-oid"),
      upstream: "origin/feature",
      upstreamRemote: "origin",
      sync: { status: "upToDate" as const, upstream: "origin/feature", ahead: 0, behind: 0 },
      ...over,
    });

    it("links a published local branch to its UPSTREAM branch, not the local ref name", () => {
      // A local `feature` tracking `origin/main` lives at `main` on the forge.
      const policy = derive({
        branches: [localBranch("main", "main-oid"), published({ upstream: "origin/main" })],
      });
      expect(policy.branchUrl).toBe("https://github.com/o/r/tree/main");
      expect(policy.forgeName).toBe("GitHub");
    });

    it("links a remote-tracking ref by dropping its remote prefix", () => {
      const policy = derive({
        branch: "origin/feature",
        branches: [localBranch("main", "main-oid"), remoteBranch("origin/feature")],
      });
      expect(policy.branchUrl).toBe("https://github.com/o/r/tree/feature");
      expect(policy.forgeName).toBe("GitHub");
    });

    it("links to the remote the branch lives on, not the default one", () => {
      const remotes = [origin, remote("fork", "gitlab.com/alice/r")];
      const upstream = derive({
        branches: [localBranch("main", "main-oid"), published({ upstream: "fork/feature", upstreamRemote: "fork" })],
        remotes,
      });
      const tracking = derive({
        branch: "fork/feature",
        branches: [localBranch("main", "main-oid"), remoteBranch("fork/feature", "fork")],
        remotes,
      });
      for (const policy of [upstream, tracking]) {
        expect(policy.branchUrl).toBe("https://gitlab.com/alice/r/-/tree/feature");
        expect(policy.forgeName).toBe("GitLab");
      }
    });

    it("hides the link when the branch's remote has no web page", () => {
      const policy = derive({
        branches: [localBranch("main", "main-oid"), published({ upstream: "backup/feature", upstreamRemote: "backup" })],
        remotes: [origin, { name: "backup", fetchUrl: "../backup.git", pushUrl: "../backup.git", isDefault: false }],
      });
      expect(policy.branchUrl).toBeNull();
    });

    it("hides the link on an unknown forge (kind null → would fall back to repo root)", () => {
      const policy = derive({
        branches: [localBranch("main", "main-oid"), published()],
        remotes: [remote("origin", "git.example.com/o/r")],
      });
      expect(policy.branchUrl).toBeNull();
      expect(policy.forgeName).toBeNull();
    });

    it("hides the link when the upstream is stale (remote branch deleted → would 404)", () => {
      const policy = derive({
        branches: [
          localBranch("main", "main-oid"),
          published({ sync: { status: "staleUpstream", upstream: "origin/feature", ahead: 1, behind: 0 } }),
        ],
      });
      expect(policy.branchUrl).toBeNull();
    });

    it("hides the link for a `.`-remote upstream (tracks another local branch)", () => {
      const policy = derive({
        branches: [
          localBranch("main", "main-oid"),
          published({ upstream: "main", upstreamRemote: "." }),
        ],
      });
      expect(policy.branchUrl).toBeNull();
    });
  });

  describe("upstreamDeleteTarget", () => {
    const tracking = (over: Partial<BranchInfo> = {}): BranchInfo => ({
      ...localBranch("feature", "local-oid"),
      upstream: "origin/feature",
      upstreamRemote: "origin",
      ...over,
    });
    const withLive = (feature: BranchInfo, extra: BranchInfo[] = [remoteBranch("origin/feature", "origin", "remote-oid")]) =>
      derive({ branches: [localBranch("main", "main-oid"), feature, ...extra] });

    it("leases a live upstream to the remote-tracking tip, not the local tip", () => {
      expect(withLive(tracking()).upstreamDeleteTarget).toEqual({
        remote: "origin",
        branch: "feature",
        oid: "remote-oid",
      });
    });

    it("is null without an upstream", () => {
      expect(withLive(localBranch("feature", "local-oid")).upstreamDeleteTarget).toBeNull();
    });

    it("is null for a differently-named upstream (someone else's branch)", () => {
      const feature = tracking({ upstream: "origin/main" });
      expect(
        withLive(feature, [remoteBranch("origin/main", "origin", "main-remote-oid")]).upstreamDeleteTarget,
      ).toBeNull();
    });

    it("is null for a `.` upstream", () => {
      expect(
        withLive(tracking({ upstream: "main", upstreamRemote: "." })).upstreamDeleteTarget,
      ).toBeNull();
    });

    it("is null when the tracking ref was pruned", () => {
      expect(withLive(tracking(), []).upstreamDeleteTarget).toBeNull();
    });

    it("is null for the current branch", () => {
      const policy = derive({
        isCurrent: true,
        currentBranch: "feature",
        branches: [tracking(), remoteBranch("origin/feature", "origin", "remote-oid")],
      });
      expect(policy.upstreamDeleteTarget).toBeNull();
    });

    it("is null for a worktree-held branch", () => {
      const policy = derive({
        branches: [tracking(), remoteBranch("origin/feature", "origin", "remote-oid")],
        worktrees: [
          worktree(),
          worktree({ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false }),
        ],
      });
      expect(policy.localDeleteMode).toBe("branch-and-worktree");
      expect(policy.upstreamDeleteTarget).toBeNull();
    });
  });
});
