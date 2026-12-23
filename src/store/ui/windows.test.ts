import { describe, expect, it } from "vitest";
import { useUi } from "@/store/ui";

describe("windows slice", () => {
  it("a Remotes deep link is dropped by closing, and by the next plain open", () => {
    const ui = useUi.getState();
    ui.openRepoSettings("remotes", { kind: "add" });
    expect(useUi.getState().repoSettingsRemotesIntent).toEqual({ kind: "add" });
    ui.closeRepoSettings();
    expect(useUi.getState().repoSettingsRemotesIntent).toBeNull();
    ui.openRepoSettings("remotes", { kind: "add" });
    ui.openRepoSettings();
    expect(useUi.getState()).toMatchObject({ repoSettingsSection: "remotes", repoSettingsRemotesIntent: null });
    ui.closeRepoSettings();
  });

  it("a repo switch drops an unconsumed Remotes deep link", () => {
    useUi.getState().openRepoSettings("remotes", { kind: "edit", remote: "origin" });
    useUi.getState().onRepoSwitched();
    expect(useUi.getState()).toMatchObject({ repoSettingsOpen: false, repoSettingsRemotesIntent: null });
  });
});
