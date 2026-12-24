// oxlint config — encodes the load-bearing architecture invariants from
// docs/rules/ as lint rules (GL-58) so they cannot silently regress. This file
// is the *enforcement* mechanism for the Tier-1 import boundaries; the prose in
// architecture-rules*.md is the rationale. Deliberately narrow: it lints the
// boundaries, not general style (the arrow-vs-function question is settled in
// the docs, not linted — see GL-59).
//
// `bun run lint` runs oxlint on the Bun runtime (`bun --bun`), which loads this
// TypeScript config natively; under Node it would need Node >= 22.18.
import { defineConfig } from "oxlint";

// Raw IPC lives only in lib/api: forbid importing `invoke` anywhere else. Other
// @tauri-apps/api modules (event/window/app) are unrestricted — only the IPC
// call is boundaried.
const RAW_INVOKE = {
  name: "@tauri-apps/api/core",
  importNames: ["invoke"],
  message:
    "Raw invoke() belongs only in src/lib/api/invoke.ts (the CommandError seam) — call a typed `api` wrapper from a store action or feature hook instead (architecture-rules.md §1).",
};

// The wrapped `invoke` (lib/api/invoke.ts converts rejections to CommandError)
// is the api wrappers' transport, not a second door for callers: confine it to
// lib/api the same way as the raw one.
const WRAPPED_INVOKE = {
  group: ["**/lib/api/invoke"],
  importNames: ["invoke"],
  message:
    "The invoke wrapper belongs only in src/lib/api/* — call a typed `api` wrapper instead (architecture-rules.md §1).",
};

// The `api` object (and its per-domain slices) is the IPC value surface. Type
// imports from lib/api are allowed everywhere; the runtime objects are confined
// to the boundary sites (stores, lib/api, documented session/probe hooks).
const API_OBJECTS = {
  group: ["**/lib/api", "**/lib/api/**"],
  importNames: [
    "api",
    "cliLauncherApi",
    "externalEditorsApi",
    "gitApi",
    "githubApi",
    "providersApi",
    "terminalApi",
    // The per-command-module slices `gitApi` is composed from (GL-341). Named
    // individually because the rule matches import names, not paths — without
    // them a component could import `stagingApi` and bypass the boundary.
    "branchesApi",
    "commitsApi",
    "conflictsApi",
    "filesApi",
    "identityApi",
    "recoveryApi",
    "remotesApi",
    "repoApi",
    "stagingApi",
    "statusApi",
    "tagsApi",
    "worktreesApi",
  ],
  allowTypeImports: true,
  message:
    "Import the `api` object only from a store action, lib/api, or a documented session/probe boundary — not ad hoc in UI (architecture-rules-react.md §1).",
};

// components/ui primitives are domain-free: no store, feature, or lib/api imports
// (lib/cn, lib/ui and other plain helpers are fine).
const UI_PURITY = {
  group: ["**/store", "**/store/**", "**/features/**", "**/lib/api", "**/lib/api/**"],
  message:
    "components/ui must stay domain-free: no store, feature, or lib/api imports (architecture-rules-react.md §2).",
};

// Import direction (architecture-rules-react.md §1 "Import direction"): a layer
// imports only layers below it — lib < store < hooks < features / components/chrome
// / navigation < app-shell (components/ui sits beside store: lib + generic hooks only). Cross-folder imports always use the
// `@/` alias (PARENT_RELATIVE_IMPORT), so anchoring on it is exact. Type-only
// imports are restricted too: a `lib` type that names a store type still makes
// `lib` unreadable without the store — declare the type in the lower layer and
// re-export it upward instead.
const LIB_PURITY = {
  group: [
    "@/store",
    "@/store/**",
    "@/features/**",
    "@/components/**",
    "@/app-shell/**",
    "@/hooks/**",
  ],
  message:
    "lib is below hooks, store, features and components: it must not import them (architecture-rules-react.md §1 Import direction).",
};
const HOOKS_PURITY = {
  group: ["@/features/**", "@/components/**", "@/app-shell/**"],
  message:
    "Shared hooks must not import features, components or app-shell (architecture-rules-react.md §1 Import direction).",
};
const STORE_PURITY = {
  group: ["@/hooks/**", "@/features/**", "@/components/**", "@/app-shell/**"],
  message:
    "Stores must not import hooks, features, components or app-shell — move a shared type or pure helper to lib (architecture-rules-react.md §1 Import direction).",
};

// Stores have a direction of their own: leaves < ui < accounts < pulls <
// identities < repo — a store imports only stores to its left, and reaches a
// higher one through the late-bound src/store/links.ts. A store "domain" is its
// facade plus everything sharing its name prefix (`repo.ts`, `repo/refreshActions.ts`,
// `repo/tab/…`), imported either as `@/store/<name>` or, between top-level store
// files, as `./<name>`. Type-only imports are fine (links.ts itself types its
// entries from the stores above). `repoRequests` is exempt: despite the prefix it
// is an import-free token/lease leaf, not part of the repo store.
//
// oxlint's regex engine has no lookahead (a pattern using one silently never
// matches), so the `repoRequests` exemption is spelled out: `repo` followed by
// anything that is not exactly `Requests`.
const REPO_DOMAIN =
  "repo(?:[A-QS-Z/].*|R(?:[^e].*|e(?:[^q].*|q(?:[^u].*|u(?:[^e].*|e(?:[^s].*|s(?:[^t].*|t(?:[^s].*|s.+)?)?)?)?)?)?)?)?";
const storeDomain = (store: string) => (store === "repo" ? REPO_DOMAIN : `${store}(?:[A-Z/].*)?`);
const storesAbove = (...stores: string[]) => ({
  regex: `^(?:@/store|\\.)/(?:${stores.map(storeDomain).join("|")})$`,
  allowTypeImports: true,
  message:
    "Stores import only downward (leaves < ui < accounts < pulls < identities < repo). Reach a higher store through storeLinks (src/store/links.ts) — architecture-rules-react.md §1 Import direction.",
});
const storeDirection = (files: string[], ...above: string[]) => ({
  files,
  rules: restrict({
    paths: [RAW_INVOKE],
    patterns: [WRAPPED_INVOKE, STORE_PURITY, storesAbove(...above), PARENT_RELATIVE_IMPORT],
  }),
});

// Parent-directory imports couple a module to its current nesting depth. Keep
// same-folder imports (`./...`) local, and use the configured `@/` alias for
// every import that crosses a folder boundary.
const PARENT_RELATIVE_IMPORT = {
  group: ["../**"],
  message: "Use the @/ alias instead of a parent-directory import.",
};

const restrict = (options: object) => ({ "no-restricted-imports": ["error", options] as const });

export default defineConfig({
  // Only the rules below run: no default category, so this stays a boundary
  // linter rather than a style one.
  categories: { correctness: "off" },
  plugins: ["react"],
  // Local rules oxlint has no native equivalent for (no-restricted-syntax).
  jsPlugins: ["./scripts/oxlint-plugin-gitlane.js"],
  ignorePatterns: [
    "dist/**",
    "node_modules/**",
    "src-tauri/**",
    "ds-bundle/**",
    ".design-sync/**",
    ".ds-sync/**",
    ".claude/**",
    "scripts/**",
    "public/**",
    "*.config.{js,ts}",
  ],
  overrides: [
    {
      files: ["src/**/*.{ts,tsx}"],
      rules: {
        ...restrict({
          paths: [RAW_INVOKE],
          patterns: [API_OBJECTS, WRAPPED_INVOKE, PARENT_RELATIVE_IMPORT],
        }),
        "gitlane/no-parent-vi-mock": "error",
        // The codebase already annotates intentional dependency omissions with
        // react-hooks/exhaustive-deps directives; define the rule so those resolve.
        // rules-of-hooks is a hard correctness gate; exhaustive-deps is advisory
        // (warn) so it never blocks CI on a deliberately partial deps array.
        "react/rules-of-hooks": "error",
        "react/exhaustive-deps": "warn",
      },
    },
    // A later block REPLACES `no-restricted-imports` options rather than merging
    // them, so every block below re-lists the restrictions it still wants.
    //
    // lib (outside lib/api, which has its own blocks further down) and shared hooks
    // keep the general boundary and add their import direction.
    {
      files: ["src/lib/**/*.{ts,tsx}"],
      rules: restrict({
        paths: [RAW_INVOKE],
        patterns: [API_OBJECTS, WRAPPED_INVOKE, LIB_PURITY, PARENT_RELATIVE_IMPORT],
      }),
    },
    {
      files: ["src/hooks/**/*.{ts,tsx}"],
      rules: restrict({
        paths: [RAW_INVOKE],
        patterns: [API_OBJECTS, WRAPPED_INVOKE, HOOKS_PURITY, PARENT_RELATIVE_IMPORT],
      }),
    },
    // Stores own domain data loading: they may import the `api` object, never raw
    // invoke — and never a feature or component.
    {
      files: ["src/store/**/*.{ts,tsx}"],
      rules: restrict({
        paths: [RAW_INVOKE],
        patterns: [WRAPPED_INVOKE, STORE_PURITY, PARENT_RELATIVE_IMPORT],
      }),
    },
    // STORE_DIRECTION — each store may not import the stores above it. These
    // follow the general store block, so they re-list its restrictions.
    storeDirection(
      ["src/store/ui.ts", "src/store/ui/**/*.ts"],
      "accounts",
      "pulls",
      "identities",
      "repo",
    ),
    storeDirection(
      ["src/store/account*.ts", "src/store/accounts/**/*.ts"],
      "pulls",
      "identities",
      "repo",
    ),
    storeDirection(["src/store/pulls*.ts", "src/store/pulls/**/*.ts"], "identities", "repo"),
    storeDirection(["src/store/identities*.ts", "src/store/identities/**/*.ts"], "repo"),
    // Documented boundary sites that legitimately import the `api` object: the PTY
    // panes facade (it builds the pane controller's IPC adapters — the sub-hooks
    // and controller never touch `api`, GL-177) and the context-menu probes /
    // destructive-preview reads in the menus folder module (GL-156/GL-319), including the
    // shared discard-all hook that owns the `previewDiscardAll` read (GL-236),
    // and the bulk sweep's preview probe over every candidate (GL-297)
    // (architecture-rules-react.md §1). The leased force-push confirm is the same
    // preview-then-write pattern, shared by the branch menu and the action bar.
    {
      files: [
        "src/features/terminal/panes/useTerminalPanes.ts",
        "src/components/chrome/overlays/menus/ActionMenu.tsx",
        "src/components/chrome/overlays/menus/branch-context-menu/destructiveActions.tsx",
        "src/components/chrome/overlays/menus/forcePushConfirm.ts",
        "src/components/chrome/overlays/menus/useBranchFastForwardProbe.ts",
        // The shared reset submenu owns the `previewReset` read both menus used to
        // make separately (GL-359).
        "src/components/chrome/overlays/menus/resetSubmenu.ts",
        "src/components/chrome/overlays/menus/useDiscardAllChanges.ts",
        "src/components/chrome/overlays/remove-detached/useRemoveDetachedPreview.ts",
        // The create-PR form's disposable range / stack-parent / template reads,
        // which live and die with one open dialog (GL-347).
        "src/features/pull-requests/create-pr/useCreatePrReads.ts",
      ],
      rules: restrict({ paths: [RAW_INVOKE], patterns: [WRAPPED_INVOKE, PARENT_RELATIVE_IMPORT] }),
    },
    // components/ui primitives stay domain-free.
    {
      files: ["src/components/ui/**/*.{ts,tsx}"],
      rules: restrict({ paths: [RAW_INVOKE], patterns: [UI_PURITY, WRAPPED_INVOKE, PARENT_RELATIVE_IMPORT] }),
    },
    // lib/api owns the IPC surface — the api objects and the wrapped invoke
    // originate here. Raw `@tauri-apps/api/core` invoke is confined further, to
    // the one module that converts rejections into CommandError. (oxlint has no
    // per-override `ignores`; overrides apply in order, so invoke.ts's own block
    // below replaces this one for that file.)
    {
      files: ["src/lib/api/**/*.{ts,tsx}"],
      rules: restrict({ paths: [RAW_INVOKE], patterns: [LIB_PURITY, PARENT_RELATIVE_IMPORT] }),
    },
    {
      files: ["src/lib/api/invoke.ts"],
      rules: restrict({ patterns: [LIB_PURITY, PARENT_RELATIVE_IMPORT] }),
    },
    // Tests mock the boundary and build fixtures, so the architecture import
    // restrictions do not apply; the parent-relative path convention still does.
    {
      files: ["src/**/*.test.{ts,tsx}", "src/test/**/*.{ts,tsx}"],
      rules: restrict({ patterns: [PARENT_RELATIVE_IMPORT] }),
    },
  ],
});
