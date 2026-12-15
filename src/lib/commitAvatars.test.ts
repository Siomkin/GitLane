import { describe, expect, it } from "vitest";
import {
  COMMIT_AVATAR_STYLES,
  DEFAULT_COMMIT_AVATAR_STYLE,
  DICEBEAR_AVATAR_STYLES,
  MAX_AVATAR_SEED_LENGTH,
  isDiceBearStyle,
  normalizeAvatarIdentityKey,
  randomAvatarSeed,
  resolveAvatarSeed,
  sanitizeAvatarSeed,
  sanitizeCommitAvatarStyle,
  sanitizeIdentityAvatarSeeds,
} from "./commitAvatars";

describe("commitAvatars", () => {
  it("defaults to initials and exposes the 7 curated CC0 procedural styles", () => {
    expect(DEFAULT_COMMIT_AVATAR_STYLE).toBe("initials");
    expect(COMMIT_AVATAR_STYLES[0]).toBe("initials");
    expect(DICEBEAR_AVATAR_STYLES).toEqual([
      "thumbs",
      "pixel-art",
      "identicon",
      "shapes",
      "rings",
      "glass",
      "lorelei",
    ]);
    expect(isDiceBearStyle("initials")).toBe(false);
    expect(isDiceBearStyle("thumbs")).toBe(true);
  });

  it("normalizes emails and falls back to author name when email is empty", () => {
    expect(normalizeAvatarIdentityKey(" Alice@Example.COM ", "Alice")).toBe(
      "alice@example.com",
    );
    expect(normalizeAvatarIdentityKey("", "  Alice Smith  ")).toBe("alice smith");
    expect(normalizeAvatarIdentityKey("   ", "Bob")).toBe("bob");
    expect(normalizeAvatarIdentityKey("", "")).toBe("");
  });

  it("resolves seeds with per-identity precedence over global seed", () => {
    const identitySeeds = { "alice@example.com": "my-look" };

    expect(resolveAvatarSeed("alice@example.com", "Alice", "")).toBe(
      "alice@example.com",
    );
    expect(resolveAvatarSeed("Alice@Example.com ", "Alice", "team-a")).toBe(
      "alice@example.com#team-a",
    );
    expect(
      resolveAvatarSeed("Alice@Example.com", "Alice", "team-a", identitySeeds),
    ).toBe("alice@example.com#my-look");
    expect(
      resolveAvatarSeed("bob@example.com", "Bob", "team-a", identitySeeds),
    ).toBe("bob@example.com#team-a");
    expect(resolveAvatarSeed("", "Alice", "team-a", identitySeeds)).toBe(
      "alice#team-a",
    );
  });

  it("ignores inherited Object.prototype keys like constructor and __proto__ when resolving seeds", () => {
    const seeds: Record<string, string> = {};
    expect(resolveAvatarSeed("", "constructor", "", seeds)).toBe("constructor");
    expect(resolveAvatarSeed("", "constructor", "team-a", seeds)).toBe("constructor#team-a");
    expect(resolveAvatarSeed("", "__proto__", "", seeds)).toBe("__proto__");
    expect(resolveAvatarSeed("", "__proto__", "team-a", seeds)).toBe("__proto__#team-a");
    expect(resolveAvatarSeed("", "toString", "", seeds)).toBe("tostring");
  });

  it("generates non-empty random avatar seeds", () => {
    const seed = randomAvatarSeed();
    expect(seed).toMatch(/^[0-9a-f]{8}$/);
  });

  it("sanitizes corrupt avatar styles safely to Initials", () => {
    expect(sanitizeCommitAvatarStyle("thumbs")).toBe("thumbs");
    expect(sanitizeCommitAvatarStyle("lorelei")).toBe("lorelei");
    expect(sanitizeCommitAvatarStyle("adventurer")).toBe("initials");
    expect(sanitizeCommitAvatarStyle("unknown-style")).toBe("initials");
    expect(sanitizeCommitAvatarStyle(42)).toBe("initials");
    expect(sanitizeCommitAvatarStyle(null)).toBe("initials");
    expect(sanitizeCommitAvatarStyle(undefined)).toBe("initials");
  });

  it("sanitizes seeds with length cap and rejects non-strings", () => {
    expect(sanitizeAvatarSeed("hello")).toBe("hello");
    expect(sanitizeAvatarSeed(123)).toBe("");
    expect(sanitizeAvatarSeed(null)).toBe("");
    const overlong = "a".repeat(MAX_AVATAR_SEED_LENGTH + 20);
    expect(sanitizeAvatarSeed(overlong)).toHaveLength(MAX_AVATAR_SEED_LENGTH);
  });

  it("sanitizes per-identity seed maps, normalizing keys and dropping empty/corrupt entries", () => {
    const overlong = "x".repeat(MAX_AVATAR_SEED_LENGTH + 10);
    expect(
      sanitizeIdentityAvatarSeeds({
        " Alice@Example.com ": "  custom-1 ",
        "bob@example.com": "   ",
        "   ": "ignored",
        "carol@example.com": 123,
        "dave@example.com": overlong,
      }),
    ).toEqual({
      "alice@example.com": "custom-1",
      "dave@example.com": "x".repeat(MAX_AVATAR_SEED_LENGTH),
    });
    expect(sanitizeIdentityAvatarSeeds(null)).toEqual({});
    expect(sanitizeIdentityAvatarSeeds(["nope"])).toEqual({});
  });
});
