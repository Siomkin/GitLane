/** Pure commit-avatar preferences, seed resolution, and sanitizers.
 * Zero external dependencies so store/ui can import it at startup without
 * pulling any DiceBear code into the initial bundle. */

export const DICEBEAR_AVATAR_STYLES = [
  "thumbs",
  "pixel-art",
  "identicon",
  "shapes",
  "rings",
  "glass",
  "lorelei",
] as const;

export type DiceBearStyleId = (typeof DICEBEAR_AVATAR_STYLES)[number];

export const COMMIT_AVATAR_STYLES = [
  "initials",
  ...DICEBEAR_AVATAR_STYLES,
] as const;

export type CommitAvatarStyle = (typeof COMMIT_AVATAR_STYLES)[number];

export const DEFAULT_COMMIT_AVATAR_STYLE: CommitAvatarStyle = "initials";

export const MAX_AVATAR_SEED_LENGTH = 128;

export interface CommitAvatarPrefs {
  style: CommitAvatarStyle;
  globalSeed: string;
  identitySeeds?: Record<string, string>;
}

const VALID_STYLES: ReadonlySet<string> = new Set(COMMIT_AVATAR_STYLES);

export function isDiceBearStyle(style: CommitAvatarStyle): style is DiceBearStyleId {
  return style !== "initials";
}

/** Normalized identity key for avatar derivation and per-identity seed lookup:
 * trimmed lower-case email, falling back to trimmed lower-case name. */
export function normalizeAvatarIdentityKey(
  email: string | null | undefined,
  name?: string | null,
): string {
  return (email?.trim() || name?.trim() || "").toLowerCase();
}

/** Compose the deterministic avatar seed for a person:
 * per-identity override takes precedence over global seed; when neither is set,
 * derives from the normalized identity key alone. */
export function resolveAvatarSeed(
  email: string | null | undefined,
  name: string | null | undefined,
  globalSeed: string,
  identitySeeds?: Record<string, string>,
): string {
  const idKey = normalizeAvatarIdentityKey(email, name);
  const rawOverride =
    idKey && identitySeeds && Object.prototype.hasOwnProperty.call(identitySeeds, idKey)
      ? identitySeeds[idKey]
      : undefined;
  const override = typeof rawOverride === "string" ? rawOverride.trim() : "";
  const effectiveCustom = override || globalSeed.trim();
  return effectiveCustom ? `${idKey}#${effectiveCustom}` : idKey;
}

/** Generate a short human-readable random seed string (8 lowercase hex chars). */
export function randomAvatarSeed(): string {
  const bytes = new Uint8Array(4);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sanitizeCommitAvatarStyle(value: unknown): CommitAvatarStyle {
  return typeof value === "string" && VALID_STYLES.has(value)
    ? (value as CommitAvatarStyle)
    : DEFAULT_COMMIT_AVATAR_STYLE;
}

export function sanitizeAvatarSeed(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.slice(0, MAX_AVATAR_SEED_LENGTH);
}

export function sanitizeIdentityAvatarSeeds(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [rawKey, rawSeed] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.trim().toLowerCase();
    if (!key || typeof rawSeed !== "string") continue;
    const cleaned = rawSeed.trim().slice(0, MAX_AVATAR_SEED_LENGTH);
    if (!cleaned) continue;
    result[key] = cleaned;
  }
  return result;
}
