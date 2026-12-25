import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useUi } from "@/store/ui";
import { useCommitAvatarUri } from "./useCommitAvatarUri";

describe("useCommitAvatarUri", () => {
  afterEach(() => {
    useUi.setState({
      commitAvatarStyle: "initials",
      commitAvatarSeed: "",
      identityAvatarSeeds: {},
    });
  });

  it("returns null when style is initials or disabled", () => {
    const { result } = renderHook(() =>
      useCommitAvatarUri("alice@example.com", "Alice"),
    );
    expect(result.current).toBeNull();

    useUi.setState({ commitAvatarStyle: "thumbs" });
    const { result: disabled } = renderHook(() =>
      useCommitAvatarUri("alice@example.com", "Alice", { enabled: false }),
    );
    expect(disabled.current).toBeNull();
  });

  it("loads the active procedural style and updates when global or per-identity seeds change", async () => {
    useUi.setState({ commitAvatarStyle: "identicon" });
    const { result } = renderHook(() =>
      useCommitAvatarUri("alice@example.com", "Alice"),
    );

    await waitFor(() => {
      expect(result.current).not.toBeNull();
    });
    const baseUri = result.current!;
    expect(baseUri.startsWith("data:image/svg+xml")).toBe(true);

    act(() => {
      useUi.getState().setCommitAvatarSeed("team-a");
    });
    const globalSeedUri = result.current!;
    expect(globalSeedUri).not.toBe(baseUri);

    act(() => {
      useUi.getState().setIdentityAvatarSeed("alice@example.com", "my-look");
    });
    const overrideUri = result.current!;
    expect(overrideUri).not.toBe(globalSeedUri);

    act(() => {
      useUi.getState().setIdentityAvatarSeed("alice@example.com", null);
    });
    expect(result.current).toBe(globalSeedUri);

    act(() => {
      useUi.getState().setCommitAvatarSeed("");
    });
    expect(result.current).toBe(baseUri);
  });
});
