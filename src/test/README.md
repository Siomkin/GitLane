# Frontend test harness

Vitest + Testing Library. Config: [`vitest.config.ts`](../../vitest.config.ts). Tests
live next to the code as `*.test.ts` / `*.test.tsx`.

The suite is split into three Vitest projects because creating a DOM world, or a
fresh module graph, per test file was the largest cost of the run:

- **`node`** — every `*.test.ts` not listed in the config's `DOM_TEST_TS`: pure
  logic, no DOM. Setup: [`setup.node.ts`](./setup.node.ts) (the in-memory
  `localStorage` shim from [`local-storage.ts`](./local-storage.ts), plus a lazy
  i18n reset hook that only runs when a test actually imports `@/lib/i18n`).
  Files share a worker's module cache (`isolate: false`): `localStorage`, spies and
  the locale are reset after each test, but a test that changes any other
  module-level state (a store, a cache) must undo it.
- **`node-isolated`** — the `node` files that call `vi.mock`, `vi.doMock`,
  `vi.unmock`, `vi.resetModules`, `vi.stubGlobal` or `vi.stubEnv`. The config finds
  them by content when it loads, so there is no list to update; each file gets its
  own module graph.
- **`dom`** — every `*.test.tsx`, plus the `DOM_TEST_TS` allowlist of `.test.ts`
  files that genuinely need a DOM (real events, `renderHook`, `window`/`document`).
  Runs on **happy-dom** (≈4× cheaper env creation than
  jsdom). Setup: [`setup.ts`](./setup.ts) (jest-dom matchers, RTL `cleanup`, the
  `localStorage` shim, and a writable `navigator.clipboard` since happy-dom's is
  getter-only).

All projects run on Vitest's `threads` pool (lower RAM and page-fault overhead
than child-process `forks`). Outside CI,
`maxWorkers` is capped at 60 % of host cores so local runs do not starve
concurrent builds or agent sessions; CI keeps Vitest's full-core default.

A `.test.ts` file that starts needing the DOM usually fails loudly in the node
project (`document is not defined`, missing jest-dom matchers): add it to
`DOM_TEST_TS`, or rename it `.test.tsx` if it gained a render. The exception is
source code behind a `typeof window !== "undefined"`-style guard: in node it
silently takes the fallback branch instead of failing. A node test asserting a browser-only branch
must stub the global explicitly (as `commitAgentImages.test.ts` stubs `Image`) or
live on the DOM list.

**happy-dom vs jsdom fidelity.** happy-dom is not byte-for-byte jsdom. A test that
needs jsdom-level fidelity opts out per-file with a `// @vitest-environment jsdom`
docblock (jsdom stays installed for these) — see
[`StackedReview.test.tsx`](../features/review/stacked-review/StackedReview.test.tsx), whose LRU
eviction assertion depends on the virtualizer's scroll-measurement timing. Known
gaps already handled: `navigator.clipboard` is getter-only (shimmed centrally in
`setup.ts`); `document.visibilityState` can't be spied on `Document.prototype`
(shadow it with an own property instead); a plain-object `dataTransfer` passed to
`fireEvent.dragStart` is merged onto happy-dom's real `DataTransfer`, so its
`effectAllowed` value doesn't round-trip to the stub (assert drag payloads by
driving the handler directly, as `branchRefDragProps.test.ts` does).

## Coverage

`bun run test:coverage` runs both projects under v8 coverage and writes
`coverage/coverage-summary.json` (git-ignored). `bun run coverage` then ratchets it per file
against [`scripts/coverage-baseline.json`](../../scripts/coverage-baseline.json):

- a file may not drop below its baseline;
- a file the baseline has never seen needs 60 % of its lines covered;
- `bun run coverage:update` records improvements, or accepts a drop deliberately. CI never
  writes the baseline;
- a moved or renamed file needs its baseline key renamed in the same change, otherwise
  it counts as new;
- exemptions are shared with the size ratchet (`EXEMPT` in `scripts/check-file-sizes.mjs`).

## Mocking the IPC boundary (`invoke`)

`lib/api` is the only code that touches Tauri — it calls `@tauri-apps/api/core`'s
`invoke`. To run stores/components that hit the backend headlessly, mock `invoke`
**inline, per test file**, with the canonical Vitest hoisted pattern:

```ts
import { describe, it, expect, beforeEach, vi } from "vitest";

// `vi.mock` is hoisted above the imports below; `vi.hoisted` makes `invokeMock`
// exist in time to be referenced by the factory.
const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// Import the code under test *after* the mock is declared.
import { usePulls } from "@/store/pulls";

beforeEach(() => invokeMock.mockReset());

it("drives a backend failure", async () => {
  invokeMock.mockRejectedValueOnce("boom");
  // … exercise the store/component, then assert on its state.
});
```

`invokeMock` is a normal `vi.fn()` — queue results with `.mockResolvedValueOnce(...)` /
`.mockRejectedValueOnce(...)`, or dispatch on the command name (the first arg) via
`.mockImplementation((cmd) => …)`. See [`store/pulls.test.ts`](../store/pulls.test.ts)
for a worked example.

> Keep this inline. A shared re-importable helper that `export`s a `vi.hoisted`
> mock does **not** survive Vitest's per-file hoisting (it throws
> `Cannot export hoisted variable` and depends on fragile import ordering), which
> is why there's no `invoke-mock.ts` module.

Many components don't need this at all — they render from store state set directly
(e.g. `useRepo.setState({ … })`), no `invoke` involved.
