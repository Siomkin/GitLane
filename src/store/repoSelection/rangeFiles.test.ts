import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompareResult } from "@/lib/api";
import { api } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { publishedRepoSession } from "@/store/repoRequests";
import { summary } from "@/test/repoFixtures";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const rangeResult = (path: string, add: number, del: number, ahead = 2): CompareResult => ({
  files: [{ path, status: "M", add, del, binary: false }],
  add,
  del,
  ahead,
  behind: 0,
});

describe("fetchRangeFiles concurrency and ownership", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    publishedRepoSession.claim();
    useRepo.setState({ summary, rangeFiles: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ignores a stale range response that resolves after a newer range request", async () => {
    const reqA = deferred<CompareResult>();
    const reqB = deferred<CompareResult>();
    const spy = vi
      .spyOn(api, "compareRefs")
      .mockReturnValueOnce(reqA.promise)
      .mockReturnValueOnce(reqB.promise);

    const pA = useRepo.getState().fetchRangeFiles("a0", "a1");
    expect(useRepo.getState().rangeFiles).toEqual({
      repoPath: summary.path,
      base: "a0",
      head: "a1",
      files: [],
      spanned: null,
      loading: true,
      error: null,
    });

    const pB = useRepo.getState().fetchRangeFiles("b0", "b1");
    expect(useRepo.getState().rangeFiles?.base).toBe("b0");

    // Range B resolves first and publishes its result.
    reqB.resolve(rangeResult("b.ts", 20, 5, 3));
    await pB;
    expect(useRepo.getState().rangeFiles).toEqual({
      repoPath: summary.path,
      base: "b0",
      head: "b1",
      files: [{ path: "b.ts", status: "M", add: 20, del: 5, binary: false }],
      spanned: 3,
      loading: false,
      error: null,
    });

    // Range A resolves late — must not overwrite Range B's published snapshot.
    reqA.resolve(rangeResult("a.ts", 99, 1, 1));
    await pA;
    expect(useRepo.getState().rangeFiles).toEqual({
      repoPath: summary.path,
      base: "b0",
      head: "b1",
      files: [{ path: "b.ts", status: "M", add: 20, del: 5, binary: false }],
      spanned: 3,
      loading: false,
      error: null,
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("ignores a stale range rejection after a newer range request succeeds", async () => {
    const reqA = deferred<CompareResult>();
    const reqB = deferred<CompareResult>();
    vi.spyOn(api, "compareRefs")
      .mockReturnValueOnce(reqA.promise)
      .mockReturnValueOnce(reqB.promise);

    const pA = useRepo.getState().fetchRangeFiles("a0", "a1");
    const pB = useRepo.getState().fetchRangeFiles("b0", "b1");

    reqB.resolve(rangeResult("b.ts", 10, 2, 1));
    await pB;

    reqA.reject(new Error("stale failure"));
    await pA;

    expect(useRepo.getState().rangeFiles).toEqual({
      repoPath: summary.path,
      base: "b0",
      head: "b1",
      files: [{ path: "b.ts", status: "M", add: 10, del: 2, binary: false }],
      spanned: 1,
      loading: false,
      error: null,
    });
  });

  it("ignores a range response that settles after the repository session changes", async () => {
    const req = deferred<CompareResult>();
    vi.spyOn(api, "compareRefs").mockReturnValueOnce(req.promise);

    const p = useRepo.getState().fetchRangeFiles("a0", "a1");
    // Simulate switching to another repo session before `req` resolves.
    publishedRepoSession.claim();
    useRepo.setState({ summary: { ...summary, path: "/other" }, rangeFiles: null });

    req.resolve(rangeResult("a.ts", 5, 1, 1));
    await p;

    expect(useRepo.getState().rangeFiles).toBeNull();
  });
});
