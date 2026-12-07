// Pure, client-side branch-name validation mirroring `git check-ref-format
// --branch` (GL-120 P2-7). This is a *pre-flight* guard so the create/rename
// dialogs reject an obviously-bad name before shelling out to git — git itself
// remains the source of truth and will still reject anything this misses. Kept
// pure (no React, no IPC) so it's trivially testable.

import { i18n } from "./i18n/instance";

/** Git pseudo-refs that must not be used as a branch's short name — a branch so
 * named collides with the real ref (`git check-ref-format --branch HEAD` fails). */
const RESERVED_NAMES = new Set(["HEAD", "FETCH_HEAD", "ORIG_HEAD", "MERGE_HEAD", "CHERRY_PICK_HEAD"]);

/**
 * Validate a proposed branch (short) name against git's ref-format rules.
 * Returns a human-readable error message when invalid, or `null` when the name
 * is acceptable.
 *
 * The rules encoded here are the branch-relevant subset of `git help
 * check-ref-format`:
 *  - not empty;
 *  - no ASCII control chars, space, or any of `~ ^ : ? * [ \`;
 *  - no `..`, no `@{`, and the name is not a lone `@`;
 *  - no leading `-` (would read as a git option), no leading/trailing `/`,
 *    no `//`, no trailing `.`;
 *  - no path component that starts with `.` or ends with `.lock`.
 */
export function validateBranchName(name: string): string | null {
  const value = name.trim();
  if (!value) return i18n.t("common:branchName.empty");

  if (value.startsWith("-")) return i18n.t("common:branchName.leadingDash");
  if (value.startsWith("/") || value.endsWith("/"))
    return i18n.t("common:branchName.outerSlash");
  if (value.endsWith("."))
    return i18n.t("common:branchName.trailingDot");
  if (value.includes("//"))
    return i18n.t("common:branchName.doubleSlash");
  if (value.includes(".."))
    return i18n.t("common:branchName.doubleDot");
  if (value.includes("@{"))
    return i18n.t("common:branchName.atBrace");
  if (value === "@") return i18n.t("common:branchName.loneAt");
  // Pseudo-refs: `git check-ref-format --branch HEAD` fails, and naming a
  // branch after one makes it ambiguous with the real ref.
  if (RESERVED_NAMES.has(value)) return i18n.t("common:branchName.reserved", { name: value });

  // Control chars (incl. DEL), space, and git's reserved punctuation.
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return i18n.t("common:branchName.controlChars");
    if (ch === " ") return i18n.t("common:branchName.spaces");
    if ("~^:?*[\\".includes(ch)) return i18n.t("common:branchName.invalidChar", { char: ch });
  }

  // Per-component rules (a name like `feature/x` has components `feature`, `x`).
  for (const part of value.split("/")) {
    if (part.startsWith("."))
      return i18n.t("common:branchName.componentLeadingDot");
    if (part.endsWith(".lock"))
      return i18n.t("common:branchName.componentDotLock");
  }

  return null;
}
