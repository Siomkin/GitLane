// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { persistedUiState, useUi } from "@/store/ui";

describe("commit avatar preferences persistence", () => {
  afterEach(() => {
    useUi.setState({
      commitAvatarStyle: "initials",
      commitAvatarSeed: "",
      identityAvatarSeeds: {},
    });
  });

  it("defaults to initials with empty seeds and persists across restarts and repo switches", () => {
    expect(useUi.getState().commitAvatarStyle).toBe("initials");
    expect(useUi.getState().commitAvatarSeed).toBe("");
    expect(useUi.getState().identityAvatarSeeds).toEqual({});

    useUi.getState().setCommitAvatarStyle("thumbs");
    useUi.getState().setCommitAvatarSeed("team-a");
    useUi.getState().setIdentityAvatarSeed(" Alice@Example.COM ", " my-look ");

    expect(useUi.getState().commitAvatarStyle).toBe("thumbs");
    expect(useUi.getState().commitAvatarSeed).toBe("team-a");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my-look",
    });

    const persisted = persistedUiState(useUi.getState());
    expect(persisted).toMatchObject({
      commitAvatarStyle: "thumbs",
      commitAvatarSeed: "team-a",
      identityAvatarSeeds: { "alice@example.com": "my-look" },
    });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState().commitAvatarStyle).toBe("thumbs");
    expect(useUi.getState().commitAvatarSeed).toBe("team-a");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my-look",
    });

    // Clearing via null or whitespace removes the per-identity entry.
    useUi.getState().setIdentityAvatarSeed("alice@example.com", "   ");
    expect(useUi.getState().identityAvatarSeeds).toEqual({});
    useUi.getState().setIdentityAvatarSeed("bob@example.com", "seed-b");
    useUi.getState().setIdentityAvatarSeed("BOB@example.com", null);
    expect(useUi.getState().identityAvatarSeeds).toEqual({});
  });

  it("sanitizes corrupt persisted commit avatar preferences during merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();

    const cleaned = merge?.(
      {
        commitAvatarStyle: "unknown-style" as never,
        commitAvatarSeed: 42 as never,
        identityAvatarSeeds: {
          " Alice@Example.com ": "  ok ",
          "bob@example.com": "   ",
          "carol@example.com": 123 as never,
        },
      },
      current,
    );

    expect(cleaned?.commitAvatarStyle).toBe("initials");
    expect(cleaned?.commitAvatarSeed).toBe("");
    expect(cleaned?.identityAvatarSeeds).toEqual({
      "alice@example.com": "ok",
    });
  });
});
