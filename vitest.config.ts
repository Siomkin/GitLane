/// <reference types="vitest/config" />
import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

// *.test.ts files that genuinely need a DOM (dispatch real events, drive
// hooks through renderHook, read window/document) and therefore run in the
// `dom` project alongside every *.test.tsx. All other *.test.ts files are
// pure logic and run in the much cheaper `node` environment — creating a
// DOM world per file was the single largest cost of the suite.
//
// A node-project test that starts needing the DOM fails loudly
// ("document is not defined"): add it here, or rename it .test.tsx if it
// gained a render.
const DOM_TEST_TS = [
  "src/components/navigation/branch-navigator/useNavigatorSections.test.ts",
  "src/features/changes/commit-modal/useConventionalFields.test.ts",
  "src/features/conflicts/useConflictResolver.test.ts",
  "src/features/terminal/panes/paneController.test.ts",
  "src/hooks/branchDragFeedback.test.ts",
  "src/hooks/branchPointerDrag.test.ts",
  "src/hooks/branchRefDragProps.test.ts",
  "src/hooks/useOsFolderDrop.test.ts",
  "src/hooks/useLazyDiffs.test.ts",
  "src/hooks/useRepoWatcher.test.ts",
  "src/lib/branchDragTargets.test.ts",
  "src/lib/i18n/instance.test.ts",
  "src/lib/openExternal.tauri.test.ts",
  "src/lib/openExternal.test.ts",
  "src/store/accountsMigrations.test.ts",
  "src/store/accountsStorage.test.ts",
  "src/store/identities.test.ts",
  "src/store/notifications.test.ts",
  "src/store/providerToken.test.ts",
  "src/store/repo/missing.test.ts",
  "src/store/repo/sectionFailures.test.ts",
  "src/store/repo/session.test.ts",
  "src/store/repo/worktreeFallback.test.ts",
];

// Pure node *.test.ts files that mock modules or stub globals/env need fresh
// module-graph isolation per file. All other pure node tests (~200 files) share
// the worker's module cache (`isolate: false` in `threads`), avoiding 200x
// redundant transform/import/setup work (~10x faster for those files).
const NEEDS_NODE_ISOLATION_PATTERN =
  /\bvi\.(?:mock|doMock|resetModules|unmock|stubGlobal|stubEnv)\b|@vitest-environment/;

function collectNodeIsolatedTests(): string[] {
  const domSet = new Set(DOM_TEST_TS);
  const isolated: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        walk(full);
      } else if (/\.(?:test|spec)\.ts$/.test(entry.name)) {
        const normalized = full.split("\\").join("/");
        if (domSet.has(normalized)) continue;
        if (NEEDS_NODE_ISOLATION_PATTERN.test(readFileSync(full, "utf8"))) {
          isolated.push(normalized);
        }
      }
    }
  };
  walk("src");
  walk("scripts");
  return isolated;
}

const NODE_ISOLATED_TESTS = collectNodeIsolatedTests();

// Dedicated test config. When this file exists Vitest ignores `vite.config.ts`
// (no auto-merge), so the `@` alias is re-declared here to keep test-time
// module resolution identical to the app's.
//
// Deliberately NO `@vitejs/plugin-react`: its only test-relevant job is the
// JSX transform, and esbuild already does that from tsconfig's
// `"jsx": "react-jsx"` — src is 100% .ts/.tsx, so nothing needs Babel. Fast
// Refresh, the plugin's real purpose, is dev-server-only. Running every file
// through Babel as well cost ~40% of the suite's wall clock (measured
// 2026-09-11: 30s -> 18s on a 6-core box).
// The app build keeps the plugin in `vite.config.ts` for Fast Refresh.
const TEST_USER_AGENT = "Mozilla/5.0 (X11; Linux x64) AppleWebKit/537.36 (KHTML, like Gecko) GitLaneTest";

export default defineConfig({
  resolve: {
    // Mirror vite.config.ts's `@` → src alias so imports resolve the same way.
    // @ts-expect-error process is a nodejs global
    alias: { "@": `${process.cwd()}/src` },
  },
  test: {
    // Worker threads avoid spawning a separate Node child process per worker
    // (cutting RAM, page faults, and IPC overhead). Under `--coverage`, `@vitest/coverage-v8` contends on
    // V8 Inspector across worker_threads inside one process (measured 71s vs 31s),
    // so coverage runs keep `forks`. Locally, cap workers at 60% of host cores so
    // full runs do not starve concurrent dev servers, Cargo builds, or agent tasks;
    // CI runs on dedicated runners and keeps Vitest's full-core default.
    // @ts-expect-error process is a nodejs global
    pool: process.argv.includes("--coverage") ? "forks" : "threads",
    // @ts-expect-error process is a nodejs global
    maxWorkers: process.env.CI ? undefined : Math.max(2, Math.floor(availableParallelism() * 0.6)),
    css: false,
    // The self-hosted CI box runs several jobs concurrently; under contention a
    // render+waitFor test can blow the 5s default even though everything is
    // mocked (seen with ReviewWorkspace's "show full diff" test). A hung test
    // still fails — just after 15s instead of 5.
    testTimeout: 15_000,
    // happy-dom and jsdom derive their default user agent from the host OS
    // ("X11; Darwin arm64", "(darwin)"), and lib/platform.ts reads it, so a Mac
    // run took different branches than Linux CI (`/Win/i` matches "Darwin").
    // Pin the Linux agent CI already sees: results and coverage stay host-independent.
    environmentOptions: {
      happyDOM: { settings: { navigator: { userAgent: TEST_USER_AGENT } } },
      jsdom: { userAgent: TEST_USER_AGENT },
    },
    // `bun run test:coverage` merges all projects into one report;
    // scripts/check-coverage.mjs ratchets it per file from coverage-summary.json.
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/**/*.d.ts", "src/components/ui/icons.tsx"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          isolate: false,
          setupFiles: ["./src/test/setup.node.ts"],
          include: ["src/**/*.{test,spec}.ts", "scripts/**/*.{test,spec}.ts"],
          exclude: [...configDefaults.exclude, ...DOM_TEST_TS, ...NODE_ISOLATED_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: "node-isolated",
          environment: "node",
          setupFiles: ["./src/test/setup.node.ts"],
          include: NODE_ISOLATED_TESTS,
        },
      },
      {
        extends: true,
        test: {
          // Runs happy-dom (≈4× cheaper env creation than jsdom). A file that
          // needs jsdom-level fidelity opts out with a `// @vitest-environment
          // jsdom` docblock (see StackedReview.test.tsx); jsdom stays installed
          // for those.
          name: "dom",
          environment: "happy-dom",
          setupFiles: ["./src/test/setup.ts"],
          include: ["src/**/*.{test,spec}.tsx", ...DOM_TEST_TS],
        },
      },
    ],
  },
});
