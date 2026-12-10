// Lifecycle interleaving for the terminal panes hook (GL-177), plus injection
// ownership (GL-176 review). The hook is rendered with a real host element and
// fake xterm/PTY adapters, so the tests drive the exact interleavings React
// cannot typecheck: repo/tab switches that must not remount hidden panes, exit
// routing to the owning pane, listener cleanup on unmount, a tab closed while
// its spawn is still in flight, and a delayed agent injection cancelled by
// unmount.
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// Pin the platform: `isWindows` is derived from the jsdom user-agent, which
// follows the machine running the tests. On Windows it would bolt the ConPTY
// stream-cursor guard onto every pane and its extra DECTCEM writes would skew
// the write-count assertions below. The guard has its own unit tests
// (streamCursorGuard.test.ts) and wiring tests (paneController.test.ts).
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isWindows: false,
}));

// Capture pty-data/pty-exit handlers so tests can fire backend events, and
// track unlisten so cleanup is observable.
const ptyEvents = vi.hoisted(() => ({
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
  deferRegistration: false,
  completeRegistration: new Map<string, () => void>(),
  rejectRegistration: new Set<string>(),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, cb: (event: { payload: unknown }) => void) => {
    if (ptyEvents.rejectRegistration.has(name)) {
      return Promise.reject(new Error(`could not listen for ${name}`));
    }
    const install = () => {
      ptyEvents.handlers.set(name, cb);
      return () => {
        ptyEvents.handlers.delete(name);
      };
    };
    if (!ptyEvents.deferRegistration) return Promise.resolve(install());
    return new Promise<() => void>((resolve) => {
      ptyEvents.completeRegistration.set(name, () => resolve(install()));
    });
  },
}));

// Headless xterm: records writes/pastes/disposal per instance, in creation
// order (instance N = the Nth pane created across all repos).
const xterm = vi.hoisted(() => {
  class FakeTerminal {
    options: Record<string, unknown>;
    modes = { bracketedPasteMode: false };
    cols = 80;
    rows = 24;
    lines: string[] = [];
    pasted: string[] = [];
    disposed = false;
    cleared = 0;
    customKeyEventHandler: ((event: KeyboardEvent) => boolean) | null = null;
    constructor(options: Record<string, unknown>) {
      this.options = options;
      instances.push(this);
    }
    unicode = { activeVersion: "6" };
    loadAddon() {}
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      this.customKeyEventHandler = handler;
    }
    open() {}
    write() {}
    writeln(text: string) {
      this.lines.push(text);
    }
    paste(text: string) {
      this.pasted.push(text);
    }
    clear() {
      this.cleared += 1;
    }
    focus() {}
    dispose() {
      this.disposed = true;
    }
    onData() {
      return { dispose: () => {} };
    }
  }
  const instances: FakeTerminal[] = [];
  return { FakeTerminal, instances };
});
vi.mock("@xterm/xterm", () => ({ Terminal: xterm.FakeTerminal }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@xterm/addon-unicode11", () => ({ Unicode11Addon: class {} }));

// jsdom has no ResizeObserver; the drawer-resize effect only needs it to exist.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
// Run refit's deferred frame synchronously so the reconcile → refit →
// pty_resize wire is observable without racing jsdom's rAF timer.
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  cb(0);
  return 0;
});

import { useTerminalPanes, type TerminalPanes } from "./useTerminalPanes";
import { ShortcutId } from "@/lib/shortcuts";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useTerminals } from "@/store/terminals";
import { useTerminalAgents } from "@/store/terminalAgents";
import { useNotifications } from "@/store/notifications";

const summaryFor = (path: string) => ({
  path,
  workdir: path,
  headBranch: "main",
  headOid: "x",
  detached: false,
  unborn: false,
  isWorktree: false,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Render the hook with its host element attached (renderHook alone leaves
 * `hostRef` empty, so reconciliation would bail before creating any pane). */
function renderPanes() {
  const result: { current: TerminalPanes } = { current: null as unknown as TerminalPanes };
  function Harness() {
    result.current = useTerminalPanes();
    return <div data-testid="host" ref={result.current.hostRef} />;
  }
  const utils = render(<Harness />);
  const host = utils.getByTestId("host");
  return { result, host, unmount: utils.unmount };
}

const spawnCalls = () => invokeMock.mock.calls.filter((c) => c[0] === "pty_spawn");
const killCalls = () => invokeMock.mock.calls.filter((c) => c[0] === "pty_kill");
const flush = () => act(async () => {});

let nextSession: number;

beforeEach(() => {
  nextSession = 1;
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) =>
    cmd === "pty_spawn" ? Promise.resolve({ sessionId: nextSession++ }) : Promise.resolve(null),
  );
  xterm.instances.length = 0;
  ptyEvents.handlers.clear();
  ptyEvents.deferRegistration = false;
  ptyEvents.completeRegistration.clear();
  ptyEvents.rejectRegistration.clear();
  useRepo.setState({ summary: summaryFor("/current") });
  useTerminals.setState({ byRepo: {} });
  useTerminalAgents.setState({ loadAgents: vi.fn() });
  useNotifications.setState({ toasts: [] });
  useUi.setState({
    terminalView: "hidden",
    terminalViewByRepo: {},
    terminalExpanded: false,
    terminalInject: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("pane lifecycle across repo/tab switches (GL-177)", () => {
  it("does not spawn a PTY until both output listeners are registered", async () => {
    ptyEvents.deferRegistration = true;
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();

    expect(spawnCalls()).toHaveLength(0);
    expect(ptyEvents.handlers.size).toBe(0);

    await act(async () => {
      ptyEvents.completeRegistration.get("pty-data")?.();
    });
    expect(spawnCalls()).toHaveLength(0);

    await act(async () => {
      ptyEvents.completeRegistration.get("pty-exit")?.();
    });
    await waitFor(() => expect(spawnCalls()).toHaveLength(1));
    expect(ptyEvents.handlers.size).toBe(2);

    const write = vi.spyOn(xterm.instances[0], "write");
    await act(async () => {
      ptyEvents.handlers.get("pty-data")?.({ payload: { sessionId: 1, data: [104, 105] } });
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("keeps readiness closed and surfaces listener registration failures", async () => {
    ptyEvents.rejectRegistration.add("pty-exit");
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });

    renderPanes();
    await flush();
    await flush();

    expect(spawnCalls()).toHaveLength(0);
    expect(useNotifications.getState().toasts.slice(-1)[0]).toMatchObject({
      kind: "error",
      title: expect.stringContaining("Terminal event transport could not start"),
    });
  });

  it("hides a terminal in a new repo and restores the original repo's live pane", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.getState().expandTerminal();
    const { host } = renderPanes();
    await flush();

    expect(spawnCalls()).toHaveLength(1);
    expect(spawnCalls()[0][1]).toMatchObject({ path: "/repoA" });
    const paneA = host.children[0] as HTMLElement;
    expect(paneA.style.display).toBe("block");

    // A repository with no terminal state stays hidden and must not spawn a
    // shell merely because repo A's terminal was open.
    await act(async () => {
      useRepo.setState({ summary: summaryFor("/repoB") });
      useUi.getState().onRepoSwitched();
    });
    await flush();

    expect(useUi.getState().terminalView).toBe("hidden");
    expect(spawnCalls()).toHaveLength(1);
    expect(xterm.instances[0].disposed).toBe(false);
    expect(paneA.style.display).toBe("none");

    // Returning to repo A restores its open state and the exact pane without a
    // respawn, preserving the terminal process and scrollback.
    await act(async () => {
      useRepo.setState({ summary: summaryFor("/repoA") });
      useUi.getState().onRepoSwitched();
    });
    await flush();

    expect(useUi.getState().terminalView).toBe("open");
    expect(spawnCalls()).toHaveLength(1);
    expect(xterm.instances).toHaveLength(1);
    expect(xterm.instances[0].disposed).toBe(false);
    expect(paneA.style.display).toBe("block");
  });

  it("routes pty-exit to the owning pane only and flips alive for the active pane", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { result } = renderPanes();
    await flush();
    await act(async () => {
      useRepo.setState({ summary: summaryFor("/repoB") });
    });
    await flush();
    expect(result.current.alive).toBe(true); // active pane = repo B, session 2

    // Repo A's shell (session 1) exits in the background.
    await act(async () => {
      ptyEvents.handlers.get("pty-exit")?.({ payload: { sessionId: 1 } });
    });

    expect(xterm.instances[0].lines.some((l) => l.includes("[shell exited]"))).toBe(true);
    expect(xterm.instances[1].lines.some((l) => l.includes("[shell exited]"))).toBe(false);
    expect(result.current.alive).toBe(true); // the ACTIVE pane is unaffected

    // Now the active pane's shell exits — the status flag must flip.
    await act(async () => {
      ptyEvents.handlers.get("pty-exit")?.({ payload: { sessionId: 2 } });
    });
    expect(result.current.alive).toBe(false);
  });

  it("routes pty-data to the owning pane only", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();
    await act(async () => {
      useRepo.setState({ summary: summaryFor("/repoB") });
    });
    await flush();

    const writeA = vi.spyOn(xterm.instances[0], "write");
    const writeB = vi.spyOn(xterm.instances[1], "write");
    await act(async () => {
      ptyEvents.handlers.get("pty-data")?.({ payload: { sessionId: 2, data: [104, 105] } });
    });
    expect(writeB).toHaveBeenCalledTimes(1);
    expect(writeA).not.toHaveBeenCalled();
  });

  it("cleans up PTY event listeners and disposes every pane on unmount", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { unmount } = renderPanes();
    await flush();
    expect(ptyEvents.handlers.size).toBe(2);

    unmount();

    // Unlisten resolves through a microtask (`unlisten.then(f => f())`).
    await waitFor(() => expect(ptyEvents.handlers.size).toBe(0));
    expect(xterm.instances[0].disposed).toBe(true);
    expect(killCalls()).toHaveLength(1);
    expect(killCalls()[0][1]).toMatchObject({ sessionId: 1 });
  });

  it("kills a spawn that resolves after its tab was closed; the replacement keeps its own session", async () => {
    // Distinct deferred per spawn so the orphan and the replacement model
    // separate backend sessions.
    const spawns = [deferred<{ sessionId: number }>(), deferred<{ sessionId: number }>()];
    const [orphanSpawn, replacementSpawn] = spawns;
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "pty_spawn" ? spawns.shift()!.promise : Promise.resolve(null),
    );
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { result } = renderPanes();
    await flush();
    expect(spawnCalls()).toHaveLength(1);

    // The user closes the tab while the shell is still starting, then opens a
    // fresh one — the closed tab's pane is disposed immediately, and the new
    // pane spawns its own session (pending on its own deferred).
    const tabId = useTerminals.getState().byRepo["/repoA"].activeId!;
    await act(async () => {
      useTerminals.getState().closeTab("/repoA", tabId);
    });
    expect(xterm.instances[0].disposed).toBe(true);
    await act(async () => {
      useTerminals.getState().openTab("/repoA");
    });
    expect(spawnCalls()).toHaveLength(2);

    // The original spawn finally resolves: its session belongs to a gone
    // pane and must be killed; the replacement then adopts its own session,
    // stays alive, and receives routed output.
    await act(async () => {
      orphanSpawn.resolve({ sessionId: 7 });
    });
    expect(killCalls().map((c) => c[1])).toContainEqual({ sessionId: 7 });

    await act(async () => {
      replacementSpawn.resolve({ sessionId: 8 });
    });
    expect(killCalls().map((c) => c[1])).not.toContainEqual({ sessionId: 8 });
    expect(result.current.alive).toBe(true);
    const write = vi.spyOn(xterm.instances[1], "write");
    await act(async () => {
      ptyEvents.handlers.get("pty-data")?.({ payload: { sessionId: 8, data: [104] } });
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("switches tabs within a repo by toggling visibility — no dispose, kill, or respawn", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { host } = renderPanes();
    await flush();

    await act(async () => {
      useTerminals.getState().openTab("/repoA");
    });
    await flush();
    expect(spawnCalls()).toHaveLength(2);
    const [elA, elB] = [...host.children] as HTMLElement[];
    expect(elA.style.display).toBe("none");
    expect(elB.style.display).toBe("block");

    const firstTabId = useTerminals.getState().byRepo["/repoA"].tabs[0].id;
    await act(async () => {
      useTerminals.getState().setActiveTab("/repoA", firstTabId);
    });

    expect(spawnCalls()).toHaveLength(2);
    expect(killCalls()).toHaveLength(0);
    expect(xterm.instances[0].disposed).toBe(false);
    expect(xterm.instances[1].disposed).toBe(false);
    expect(elA.style.display).toBe("block");
    expect(elB.style.display).toBe("none");
  });

  it("disposes a background repo's panes when its terminals are dropped", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();
    await act(async () => {
      useRepo.setState({ summary: summaryFor("/repoB") });
    });
    await flush();

    // Closing repo A's app tab drops its terminal tabs; reconcile must kill
    // the background shell instead of leaving it running with no UI.
    await act(async () => {
      useTerminals.getState().closeRepoTerminals("/repoA");
    });

    expect(xterm.instances[0].disposed).toBe(true);
    expect(killCalls().map((c) => c[1])).toContainEqual({ sessionId: 1 });
    expect(xterm.instances[1].disposed).toBe(false);
  });

  it("re-fits and resizes the active pane's PTY when the drawer expands", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush(); // session 1 adopted

    const resizes = () => invokeMock.mock.calls.filter((c) => c[0] === "pty_resize");
    const before = resizes().length;
    await act(async () => {
      useUi.setState({ terminalExpanded: true });
    });

    const after = resizes();
    expect(after.length).toBeGreaterThan(before);
    expect(after[after.length - 1][1]).toEqual({ sessionId: 1, cols: 80, rows: 24 });
  });
});

describe("delayed injection delivery and cancellation (GL-177)", () => {
  it("launches an agent draft in a new pane without typing into the running pane", async () => {
    vi.useFakeTimers();
    useRepo.setState({
      summary: summaryFor("/repoA"),
    });
    useUi.setState({ terminalView: "open" });
    const { unmount } = renderPanes();
    await flush();
    const existingId = useTerminals.getState().byRepo["/repoA"].activeId;

    await act(async () => {
      useUi.getState().sendToTerminal("the prompt", "codex --model gpt-5.6-sol");
    });
    await flush();
    await flush();

    expect(spawnCalls()).toHaveLength(2);
    expect(useTerminals.getState().byRepo["/repoA"].activeId).not.toBe(existingId);
    const writes = invokeMock.mock.calls.filter((call) => call[0] === "pty_write");
    expect(writes).toContainEqual([
      "pty_write",
      expect.objectContaining({ sessionId: 2 }),
    ]);
    expect(writes.some((call) => call[1]?.sessionId === 1)).toBe(false);

    useUi.getState().cancelAgentCommitDraft();
    unmount();
  });

  it("submits the agent-launch command with a trailing CR (Windows ConPTY)", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "claude",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush();

    const launch = invokeMock.mock.calls.find((call) => call[0] === "pty_write");
    expect(launch).toBeTruthy();
    const data = (launch![1] as { data: Uint8Array }).data;
    expect(data[data.length - 1]).toBe(0x0d);
    expect(new TextDecoder().decode(data)).toBe("claude\r");
  });

  it("runAgent submits with a trailing CR", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { result } = renderPanes();
    await flush();

    await act(async () => {
      result.current.runAgent("codex --model gpt-5.6-sol");
    });
    await flush();

    const write = invokeMock.mock.calls.find((call) => call[0] === "pty_write");
    expect(write).toBeTruthy();
    const data = (write![1] as { data: Uint8Array }).data;
    expect(new TextDecoder().decode(data)).toBe("codex --model gpt-5.6-sol\r");
  });

  it("delivers an agent-launch injection once output goes quiet with bracketed paste on", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "claude",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush(); // launch write resolved; the prompt-wait timer is armed

    // Bracketed paste alone is not readiness — stream boot frames so the quiet
    // window keeps resetting. Paste must stay deferred while output arrives.
    xterm.instances[0].modes.bracketedPasteMode = true;
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        ptyEvents.handlers.get("pty-data")?.({ payload: { sessionId: 1, data: [65] } });
        vi.advanceTimersByTime(200);
      });
      expect(xterm.instances[0].pasted).toHaveLength(0);
    }

    // …and it delivers once the quiet window has elapsed with the mode on.
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    expect(xterm.instances[0].pasted).toEqual(["the prompt"]);
    expect(useUi.getState().terminalInject).toBeNull();

    // …and presses Enter for the user shortly after, so the agent starts
    // working without a manual keystroke. The timer must survive the effect
    // cleanup that clearing the injection triggers.
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    const writes = invokeMock.mock.calls.filter((call) => call[0] === "pty_write");
    const decoded = writes.map((call) => new TextDecoder().decode((call[1] as { data: Uint8Array }).data));
    expect(decoded).toEqual(["claude\r", "\r"]);
  });

  it("ignores a pre-launch lastOutputAt when measuring quiescence", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    // Idle shell wrote its prompt long before the agent launch — that timestamp
    // must not satisfy the quiet gate on its own.
    await act(async () => {
      ptyEvents.handlers.get("pty-data")?.({ payload: { sessionId: 1, data: [36] } });
      vi.advanceTimersByTime(60_000);
    });

    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "claude",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush();

    xterm.instances[0].modes.bracketedPasteMode = true;
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    // 500 ms < QUIET_MS (600); a stale pre-launch timestamp would have pasted.
    expect(xterm.instances[0].pasted).toHaveLength(0);

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(xterm.instances[0].pasted).toEqual(["the prompt"]);
    expect(useUi.getState().terminalInject).toBeNull();
  });

  it("never presses Enter for an injection with no agent command", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    // No command means the text goes to whatever is running — usually a plain
    // shell, where a CR would execute the prompt's lines. Paste, never submit.
    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "line one\nline two",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(xterm.instances[0].pasted).toEqual(["line one\nline two"]);
    expect(invokeMock.mock.calls.filter((call) => call[0] === "pty_write")).toHaveLength(0);
  });

  it("withholds the Enter when the agent's session is gone before it fires", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "claude",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush();

    xterm.instances[0].modes.bracketedPasteMode = true;
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    expect(xterm.instances[0].pasted).toEqual(["the prompt"]);

    // The agent (and its PTY) dies inside the 150 ms window. Enter must not
    // land: whatever owns that terminal next did not accept the paste.
    await act(async () => {
      ptyEvents.handlers.get("pty-exit")?.({ payload: { sessionId: 1, code: 0 } });
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    const writes = invokeMock.mock.calls
      .filter((call) => call[0] === "pty_write")
      .map((call) => new TextDecoder().decode((call[1] as { data: Uint8Array }).data));
    expect(writes).toEqual(["claude\r"]);
  });

  it("does not mistake the shell's bracketed-paste mode for an agent-ready prompt", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    // zsh may already enable bracketed paste at its own prompt. The command
    // must launch first; that inherited mode cannot release the queued text.
    xterm.instances[0].modes.bracketedPasteMode = true;
    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "codex",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(xterm.instances[0].pasted).toHaveLength(0);
    expect(useUi.getState().terminalInject).not.toBeNull();

    // Agent startup leaves the shell input mode, then enables bracketed paste
    // for its own prompt. Only that post-launch transition releases the text
    // (after the quiet window from launch, since there is no post-launch output).
    xterm.instances[0].modes.bracketedPasteMode = false;
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(xterm.instances[0].pasted).toHaveLength(0);

    xterm.instances[0].modes.bracketedPasteMode = true;
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    expect(xterm.instances[0].pasted).toEqual(["the prompt"]);
    expect(useUi.getState().terminalInject).toBeNull();
  });

  it("fails closed instead of pasting multiline text when agent readiness is never observed", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    await act(async () => {
      useUi
        .getState()
        .sendToTerminal("review the diff\n$(touch should-not-run)\nfinish", "codex");
    });
    await flush();

    // Model an agent that exits back to a plain shell without ever enabling
    // bracketed paste. The old eight-second fallback pasted these lines raw.
    await act(async () => {
      vi.advanceTimersByTime(8_100);
    });

    expect(xterm.instances[1].pasted).toHaveLength(0);
    expect(xterm.instances[1].lines.some((line) => line.includes("queued text was not pasted")))
      .toBe(true);
    expect(useUi.getState().terminalInject).toBeNull();
    expect(useNotifications.getState().toasts.slice(-1)[0]?.title).toContain(
      "agent prompt could not be verified",
    );
  });

  it("keeps an agent injection pinned when another tab becomes active", async () => {
    vi.useFakeTimers();
    useRepo.setState({
      summary: summaryFor("/repoA"),
    });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await flush();

    await act(async () => {
      useUi.getState().sendToTerminal("review the staged changes", "codex");
    });
    await flush();
    await flush();

    const targetTabId = useUi.getState().terminalInject?.tabId;
    expect(targetTabId).toBe(useTerminals.getState().byRepo["/repoA"].activeId);
    let otherTabId = "";
    await act(async () => {
      otherTabId = useTerminals.getState().openTab("/repoA");
    });
    await flush();
    await flush();
    expect(useTerminals.getState().byRepo["/repoA"].activeId).toBe(otherTabId);

    xterm.instances[1].modes.bracketedPasteMode = true;
    await act(async () => {
      vi.advanceTimersByTime(700);
    });

    expect(xterm.instances[1].pasted).toEqual(["review the staged changes"]);
    expect(xterm.instances[2].pasted).toHaveLength(0);
    const writes = invokeMock.mock.calls.filter((call) => call[0] === "pty_write");
    expect(writes).toContainEqual([
      "pty_write",
      expect.objectContaining({ sessionId: 2 }),
    ]);
    expect(writes.some((call) => call[1]?.sessionId === 3)).toBe(false);
    useUi.getState().cancelAgentCommitDraft();
  });

  it("cancels a pending agent-launch injection on unmount — no late paste", async () => {
    vi.useFakeTimers();
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { result, unmount } = renderPanes();
    await flush();
    expect(result.current.alive).toBe(true);

    // Queue "open in terminal" text behind an agent launch: the launch write
    // succeeds, then the hook polls for the agent prompt before pasting.
    await act(async () => {
      useUi.setState({
        terminalInject: {
          text: "the prompt",
          command: "claude",
          repoKey: "/repoA",
          tabId: useTerminals.getState().byRepo["/repoA"].activeId,
        },
      });
    });
    await flush(); // launch write resolved; the prompt-wait timer is armed

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(10_000); // past the poll interval AND the 8s timeout
    });

    // The cancelled wait must neither paste nor consume the injection.
    expect(xterm.instances[0].pasted).toHaveLength(0);
    expect(useUi.getState().terminalInject).not.toBeNull();
  });
});

describe("terminal injection ownership (GL-176 review)", () => {
  it("discards an injection queued for another repo instead of delivering it", () => {
    renderHook(() => useTerminalPanes());

    // A launch failed in /original (injection kept queued), then the user
    // switched repos — the stale injection must die, not follow the switch.
    act(() => {
      useUi.setState({
        terminalInject: {
          text: "secret prompt",
          command: "claude",
          repoKey: "/original",
          tabId: "original-tab",
        },
      });
    });

    expect(useUi.getState().terminalInject).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("pty_write", expect.anything());
  });

  it("keeps an injection owned by the active repo queued while no pane is alive", () => {
    renderHook(() => useTerminalPanes());

    act(() => {
      useUi.setState({
        terminalInject: {
          text: "prompt",
          command: "claude",
          repoKey: "/current",
          tabId: null,
        },
      });
    });

    // Owned by the active repo but nothing alive yet → stays queued for the
    // pane, exactly as before.
    expect(useUi.getState().terminalInject).not.toBeNull();
  });

  it("sendToTerminal stamps the injection with the active repo and tab", () => {
    useUi.getState().sendToTerminal("the text", "claude");
    expect(useUi.getState().terminalInject).toMatchObject({
      text: "the text",
      command: "claude",
      repoKey: "/current",
      tabId: useTerminals.getState().byRepo["/current"].activeId,
    });
    expect(useTerminals.getState().byRepo["/current"].tabs).toHaveLength(1);
  });

  it("sendToTerminal never launches an agent in a remote repository's server shell", () => {
    const remote = "ssh://devbox/srv/app";
    useRepo.setState({ summary: summaryFor(remote) });

    useUi.getState().sendToTerminal("the text", "claude");
    expect(useUi.getState().terminalInject).toBeNull();
    expect(useTerminals.getState().byRepo[remote]).toBeUndefined();

    // Plain text with no agent command is still a paste into the shell.
    useUi.getState().sendToTerminal("plain text");
    expect(useUi.getState().terminalInject).toMatchObject({ text: "plain text", repoKey: remote });
  });
});

describe("terminal font vs CSP", () => {
  it("sizes xterm and the pane mount with the app body size, as style attributes", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { host } = renderPanes();
    await waitFor(() => expect(xterm.instances.length).toBe(1));

    expect(xterm.instances[0].options.fontSize).toBe(13);
    const pane = host.firstElementChild as HTMLElement;
    expect(pane.style.fontSize).toBe("13px");
  });

  it("uses Unicode 11 cell widths so emoji occupy two columns like macOS Terminal", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    renderPanes();
    await waitFor(() => expect(xterm.instances.length).toBe(1));

    expect(xterm.instances[0].options.allowProposedApi).toBe(true);
    expect(xterm.instances[0].unicode.activeVersion).toBe("11");
  });

  it("copies the xterm palette onto the pane as CSS variables so ANSI classes survive CSP", async () => {
    useRepo.setState({ summary: summaryFor("/repoA") });
    useUi.setState({ terminalView: "open" });
    const { host } = renderPanes();
    await waitFor(() => expect(xterm.instances.length).toBe(1));

    const pane = host.firstElementChild as HTMLElement;
    expect(pane.style.getPropertyValue("--gl-term-fg")).toBeTruthy();
    expect(pane.style.getPropertyValue("--gl-term-2")).toBe("#2f9e7e");
    expect(pane.style.getPropertyValue("--gl-term-3")).toBe("#b8860b");
  });

  it("yields terminal-safe GitLane shortcuts only when executable and preserves shell/layout control chords", async () => {
    useRepo.setState({ summary: summaryFor("/repoA"), openPaths: ["/repoA", "/repoB"] });
    useUi.setState({ terminalView: "open", shortcutOverrides: {} });
    renderPanes();
    await waitFor(() => expect(xterm.instances.length).toBe(1));

    const handler = xterm.instances[0].customKeyEventHandler!;
    expect(handler).toBeTypeOf("function");

    const keyDown = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

    // Built-in ToggleTerminal default (Ctrl+Shift+T on Linux/Windows) yields to GitLane (returns false),
    // while plain Ctrl+T stays with Bash (transpose-chars) and Ctrl+C stays with xterm/PTY.
    expect(handler(keyDown({ code: "KeyT", key: "T", ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(handler(keyDown({ code: "KeyT", key: "t", ctrlKey: true }))).toBe(true);
    expect(handler(keyDown({ code: "KeyC", key: "c", ctrlKey: true }))).toBe(true);

    // With only 2 tabs open, Ctrl+3 has no third tab (and Ctrl+1 is already active),
    // so xterm keeps them (e.g. Ctrl+3 sends Escape to the shell) while Ctrl+2 yields.
    expect(handler(keyDown({ code: "Digit3", key: "3", ctrlKey: true }))).toBe(true);
    expect(handler(keyDown({ code: "Digit1", key: "1", ctrlKey: true }))).toBe(true);
    expect(handler(keyDown({ code: "Digit2", key: "2", ctrlKey: true }))).toBe(false);
    expect(handler(keyDown({ code: "PageDown", key: "PageDown", ctrlKey: true }))).toBe(false);

    // With 3 tabs open, Ctrl+3 can switch tabs so xterm yields; with 1 tab open, Ctrl+PageDown stays in xterm.
    useRepo.setState({ openPaths: ["/repoA", "/repoB", "/repoC"] });
    expect(handler(keyDown({ code: "Digit3", key: "3", ctrlKey: true }))).toBe(false);
    useRepo.setState({ openPaths: ["/repoA"] });
    expect(handler(keyDown({ code: "PageDown", key: "PageDown", ctrlKey: true }))).toBe(true);

    // Even if ToggleTerminal is rebound to Ctrl+C or Ctrl+T, xterm keeps both for the shell.
    useUi.setState({ shortcutOverrides: { [ShortcutId.ToggleTerminal]: { mod: true, code: "KeyC" } } });
    expect(handler(keyDown({ code: "KeyC", key: "c", ctrlKey: true }))).toBe(true);
    useUi.setState({ shortcutOverrides: { [ShortcutId.ToggleTerminal]: { mod: true, code: "KeyT" } } });
    expect(handler(keyDown({ code: "KeyT", key: "t", ctrlKey: true }))).toBe(true);

    // Non-US layout: Ctrl+Shift+Slash producing `_` (C0 US) stays in xterm even when rebound.
    useUi.setState({
      shortcutOverrides: { [ShortcutId.ToggleTerminal]: { mod: true, shift: true, code: "Slash" } },
    });
    expect(handler(keyDown({ code: "Slash", key: "_", ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(handler(keyDown({ code: "Slash", key: "?", ctrlKey: true, shiftKey: true }))).toBe(false);

    // Bare keys and open overlays stay with xterm/normal handling.
    useUi.setState({ shortcutOverrides: { [ShortcutId.ToggleTerminal]: { code: "KeyT" } } });
    expect(handler(keyDown({ code: "KeyT", key: "t" }))).toBe(true);

    useUi.setState({ shortcutOverrides: {}, settingsOpen: true });
    expect(handler(keyDown({ code: "KeyT", key: "T", ctrlKey: true, shiftKey: true }))).toBe(true);
    useUi.setState({ settingsOpen: false, shortcutOverrides: {} });
  });
});
