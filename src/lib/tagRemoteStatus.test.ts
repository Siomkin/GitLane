import { describe, expect, it } from "vitest";
import {
  classifyTagRemoteStatus,
  splitRemoteRefName,
  TagRemoteStatus,
  type RemoteTagsSnapshot,
} from "./tagRemoteStatus";

const A = "a".repeat(40);
const B = "b".repeat(40);
const T = "c".repeat(40);
const T2 = "d".repeat(40);

function readySnapshot(
  tags: RemoteTagsSnapshot["tags"],
  overrides: Partial<RemoteTagsSnapshot> = {},
): RemoteTagsSnapshot {
  return {
    remote: "origin",
    status: "ready",
    tags,
    truncated: false,
    ...overrides,
  };
}

describe("classifyTagRemoteStatus", () => {
  it("classifies matching lightweight and annotated tags as synced", () => {
    const snap = readySnapshot({
      "v1.0.0": { oid: A, peeledOid: null },
      "v2.0.0": { oid: T, peeledOid: B },
    });
    expect(classifyTagRemoteStatus("v1.0.0", A, A, snap)).toBe(TagRemoteStatus.Synced);
    expect(classifyTagRemoteStatus("v2.0.0", T, B, snap)).toBe(TagRemoteStatus.Synced);
  });

  it("falls back to peeled commit OID when refOid is omitted", () => {
    const snap = readySnapshot({
      "v1.0.0": { oid: A, peeledOid: null },
      "v2.0.0": { oid: T, peeledOid: B },
    });
    expect(classifyTagRemoteStatus("v1.0.0", null, A, snap)).toBe(TagRemoteStatus.Synced);
    expect(classifyTagRemoteStatus("v2.0.0", undefined, B, snap)).toBe(TagRemoteStatus.Synced);
    expect(classifyTagRemoteStatus("v2.0.0", null, A, snap)).toBe(TagRemoteStatus.Diverged);
  });

  it("classifies mismatched OIDs (including re-annotated tags on same commit) as diverged", () => {
    const snap = readySnapshot({
      "v1.0.0": { oid: A, peeledOid: null },
      "v2.0.0": { oid: T, peeledOid: B },
    });
    expect(classifyTagRemoteStatus("v1.0.0", B, B, snap)).toBe(TagRemoteStatus.Diverged);
    expect(classifyTagRemoteStatus("v2.0.0", T2, B, snap)).toBe(TagRemoteStatus.Diverged);
  });

  it("classifies absent local tags as localOnly only when snapshot is complete", () => {
    const complete = readySnapshot({ "v1.0.0": { oid: A, peeledOid: null } });
    expect(classifyTagRemoteStatus("v3.0.0", A, A, complete)).toBe(TagRemoteStatus.LocalOnly);

    const truncated = readySnapshot(
      { "v1.0.0": { oid: A, peeledOid: null } },
      { truncated: true },
    );
    expect(classifyTagRemoteStatus("v3.0.0", A, A, truncated)).toBe(TagRemoteStatus.Unknown);
    expect(classifyTagRemoteStatus("v1.0.0", A, A, truncated)).toBe(TagRemoteStatus.Synced);
  });

  it("returns unknown when unqueried, remote is absent, or status is error", () => {
    expect(
      classifyTagRemoteStatus("v1.0.0", A, A, {
        remote: null,
        status: "idle",
        tags: null,
        truncated: false,
      }),
    ).toBe(TagRemoteStatus.Unknown);

    expect(
      classifyTagRemoteStatus("v1.0.0", A, A, {
        remote: "origin",
        status: "error",
        tags: { "v1.0.0": { oid: A, peeledOid: null } },
        truncated: false,
      }),
    ).toBe(TagRemoteStatus.Unknown);
  });

  it("ignores prototype keys when checking tag presence", () => {
    const snap = readySnapshot({});
    expect(classifyTagRemoteStatus("toString", A, A, snap)).toBe(TagRemoteStatus.LocalOnly);
  });
});

describe("splitRemoteRefName", () => {
  it("splits standard remote/branch refs", () => {
    expect(splitRemoteRefName("origin/feature/login", ["origin"])).toEqual({
      remote: "origin",
      branch: "feature/login",
    });
  });

  it("matches longest configured remote name when remote contains slashes", () => {
    expect(splitRemoteRefName("team/upstream/main", ["team", "team/upstream"])).toEqual({
      remote: "team/upstream",
      branch: "main",
    });
  });

  it("falls back to first slash when no configured remote matches", () => {
    expect(splitRemoteRefName("other/dev/fix", ["origin"])).toEqual({
      remote: "other",
      branch: "dev/fix",
    });
  });

  it("returns null remote when ref has no slash", () => {
    expect(splitRemoteRefName("main", ["origin"])).toEqual({
      remote: null,
      branch: "main",
    });
  });
});
