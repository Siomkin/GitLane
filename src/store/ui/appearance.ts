// Theme, density, and the per-identity colours the graph paints with. All of it
// is a user preference, so all of it persists and none of it resets on a repo
// switch.
import type { AccentColor } from "@/lib/accent";
import {
  sanitizeLanguagePreference,
  type LanguagePreference,
  type SupportedLocale,
} from "@/lib/i18n/locales";
import type { Theme } from "@/lib/theme";
import { ChangesView, FileListView } from "@/lib/ui";
import { persistedKeys, type SliceSet } from "./slice";

export type { LanguagePreference, SupportedLocale, Theme };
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
  /** Set (colour) or clear (null) the custom colour for an email. */
  setIdentityColor: (email: string, color: string | null) => void;
}

const PERSISTED = [
  "theme",
  "accent",
  "density",
  "language",
  "showCommitNodeIcons",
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
