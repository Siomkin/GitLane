// Theme, density, and the per-identity colours the graph paints with. All of it
// is a user preference, so all of it persists and none of it resets on a repo
// switch.
import type { AccentColor } from "@/lib/accent";
import {
  DEFAULT_COMMIT_AVATAR_STYLE,
  sanitizeAvatarSeed,
  sanitizeCommitAvatarStyle,
  sanitizeIdentityAvatarSeeds,
  type CommitAvatarStyle,
} from "@/lib/commitAvatars";
import {
  sanitizeLanguagePreference,
  type LanguagePreference,
  type SupportedLocale,
} from "@/lib/i18n/locales";
import type { Theme } from "@/lib/theme";
import { ChangesView, FileListView } from "@/lib/ui";
import { persistedKeys, type SliceSet } from "./slice";

export type { CommitAvatarStyle, LanguagePreference, SupportedLocale, Theme };
export {
  DEFAULT_COMMIT_AVATAR_STYLE,
  sanitizeAvatarSeed,
  sanitizeCommitAvatarStyle,
  sanitizeIdentityAvatarSeeds,
};
export type Density = "Comfortable" | "Compact";

export interface AppearanceSlice {
  theme: Theme;
  accent: AccentColor;
  density: Density;
  /** Preferred UI language (`"system"` follows OS preferred languages). */
  language: LanguagePreference;
  /** Paint author initials / bundled agent marks on commit nodes. When false,
   * GraphLayer bypasses identity resolution and paints the classic dots. */
  showCommitNodeIcons: boolean;
  /** Human commit-author avatar style (`"initials"` default, or one of the 7
   * curated CC0 local DiceBear styles). */
  commitAvatarStyle: CommitAvatarStyle;
  /** Optional global avatar seed combined with every human author's normalized
   * identity key (unless overridden per identity). */
  commitAvatarSeed: string;
  /** Optional per-identity avatar seed overrides keyed by lower-cased email. */
  identityAvatarSeeds: Record<string, string>;
  /** User-chosen identity colours, keyed by lower-cased email. Overrides the
   * deterministic `identityColor` hash wherever a person's avatar is painted
   * (graph node, hover card, commit People rows, author block). */
  identityColors: Record<string, string>;
  /** How file lists are grouped. Shared across the commit / working /
   * merged-selection inspectors and the stacked "review all" ordering so
   * switching in one place is reflected everywhere. */
  fileListView: FileListView;
  /** Changes tab view: Staging area (default) or Include. Read anything that is
   * not `ChangesView.Include` as Staging area, so a corrupt saved value degrades to it. */
  changesView: ChangesView;

  setTheme: (theme: Theme) => void;
  setAccent: (accent: AccentColor) => void;
  setDensity: (density: Density) => void;
  setLanguage: (language: LanguagePreference) => void;
  setFileListView: (view: FileListView) => void;
  setChangesView: (view: ChangesView) => void;
  setShowCommitNodeIcons: (show: boolean) => void;
  setCommitAvatarStyle: (style: CommitAvatarStyle) => void;
  setCommitAvatarSeed: (seed: string) => void;
  /** Set (non-empty seed) or clear (null/empty) the avatar seed override for an email. */
  setIdentityAvatarSeed: (email: string, seed: string | null) => void;
  /** Set (colour) or clear (null) the custom colour for an email. */
  setIdentityColor: (email: string, color: string | null) => void;
}

const PERSISTED = [
  "theme",
  "accent",
  "density",
  "language",
  "showCommitNodeIcons",
  "commitAvatarStyle",
  "commitAvatarSeed",
  "identityAvatarSeeds",
  "identityColors",
  "fileListView",
  "changesView",
] as const;

export const persistedAppearance = (s: AppearanceSlice) => persistedKeys(s, PERSISTED);

export function createAppearanceSlice(set: SliceSet<AppearanceSlice>): AppearanceSlice {
  return {
    theme: "system",
    accent: "green",
    density: "Compact",
    language: "system",
    showCommitNodeIcons: true,
    commitAvatarStyle: DEFAULT_COMMIT_AVATAR_STYLE,
    commitAvatarSeed: "",
    identityAvatarSeeds: {},
    identityColors: {},
    fileListView: FileListView.Path,
    changesView: ChangesView.Staging,

    setTheme: (theme) => set({ theme }),
    setAccent: (accent) => set({ accent }),
    setDensity: (density) => set({ density }),
    setLanguage: (language) => set({ language: sanitizeLanguagePreference(language) }),
    setFileListView: (view) => set((s) => (s.fileListView === view ? s : { fileListView: view })),
    setChangesView: (view) => set((s) => (s.changesView === view ? s : { changesView: view })),
    setShowCommitNodeIcons: (show) => set({ showCommitNodeIcons: show }),
    setCommitAvatarStyle: (style) =>
      set({ commitAvatarStyle: sanitizeCommitAvatarStyle(style) }),
    setCommitAvatarSeed: (seed) =>
      set({ commitAvatarSeed: sanitizeAvatarSeed(seed) }),
    setIdentityAvatarSeed: (email, seed) =>
      set((s) => {
        const key = email.trim().toLowerCase();
        if (!key) return {};
        const next = { ...s.identityAvatarSeeds };
        const cleaned = typeof seed === "string" ? sanitizeAvatarSeed(seed.trim()) : "";
        if (cleaned) next[key] = cleaned;
        else delete next[key];
        return { identityAvatarSeeds: next };
      }),
    setIdentityColor: (email, color) =>
      set((s) => {
        const key = email.trim().toLowerCase();
        if (!key) return {};
        const next = { ...s.identityColors };
        if (color) next[key] = color;
        else delete next[key];
        return { identityColors: next };
      }),
  };
}
