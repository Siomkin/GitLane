import { describe, expect, it } from "vitest";
import { isRedactedRemoteUrl } from "./remoteUrlRedaction";

describe("isRedactedRemoteUrl", () => {
  it.each([
    "https://***@example.com/team/repo.git",
    "https://%2A%2A%2A@example.com/team/repo.git",
    "https://alice:***@example.com/team/repo.git",
    "https://example.com/team/repo.git?access_token=***",
    "https://example.com/team/repo.git?ACCESS_TOKEN=***&ref=main",
    "https://example.com/team/repo.git?oauth_access_token=***",
    "https://example.com/team/repo.git?private_token=***#top",
  ])("flags %s", (url) => expect(isRedactedRemoteUrl(url)).toBe(true));

  it.each([
    "",
    "git@example.com:team/repo.git",
    "https://alice@example.com/team/repo.git",
    "https://example.com/team/***",
    "https://example.com/team/repo.git?access_token=***x",
    "https://%E0%A4%A@example.com/team/repo.git",
  ])("passes %s", (url) => expect(isRedactedRemoteUrl(url)).toBe(false));
});
