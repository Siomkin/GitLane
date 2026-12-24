// The xterm.js + PTY lifecycle for the integrated terminal, now multi-pane.
//
// Each terminal tab (see `store/terminals.ts`) owns one live xterm instance and
// one Rust PTY session. Every pane stays mounted for the rest of the app session — its
// DOM element lives inside the drawer (mounted from the first open on) and is only hidden (CSS)
// when it isn't the active repo's active tab. So switching repos or tabs just
// toggles visibility; nothing is disposed and no scrollback is lost. A PTY dies
// only when the user closes that tab (via `store/terminals` → this hook) or the
// shell itself exits.
//
// This hook is the facade (GL-177): it builds the pane controller with real
// xterm/DOM/api adapters, reads the stores, and composes the pieces that each
// change for their own reason — `usePtyEvents` (event transport),
// `usePaneReconciler` (panes ↔ tab state), and `useTerminalInjection` (the
// "open in terminal" paste queue). The pane bookkeeping itself — creation and
// disposal, event routing, refit, and the single failure-surfacing write path —
// lives in `paneController.ts` (GL-176). This file is the documented `api`
// boundary for the terminal feature (oxlint.config.ts); the sub-hooks never
// touch `api` directly.

import { useReducer, useRef, type RefObject } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import "@xterm/xterm/css/xterm.css";
import { api, type TerminalAgent } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { visualTabOrder } from "@/store/repo/tab/tabOrder";
import { overlayOpen, useUi } from "@/store/ui";
import { useTerminals } from "@/store/terminals";
import { useTerminalAgents } from "@/store/terminalAgents";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { applyXtermThemeVars, xtermTheme } from "@/features/terminal/xtermTheme";
import "@/features/terminal/xtermAnsi.css";
import { selectEnabledAgents } from "@/features/terminal/agents";
import { ShortcutId, matchTerminalSafeShortcut } from "@/lib/shortcuts";
import { MONO_FONT, TERMINAL_FONT_SIZE } from "@/lib/ui";
import { isMac, isWindows } from "@/lib/platform";
import { PaneController, type PaneView } from "./paneController";
import { StreamCursorGuard } from "./streamCursorGuard";
import { usePtyEvents } from "./usePtyEvents";
import { usePaneReconciler } from "./usePaneReconciler";
import { useTerminalInjection } from "./useTerminalInjection";

export interface TerminalPanes {
  /** Attach to the shared host element that holds every pane's mount div. */
  hostRef: RefObject<HTMLDivElement | null>;
  /** Whether the *active* tab's PTY is running (drives the status dot). */
  alive: boolean;
  /** Agent targets to render as toolbar buttons. */
  agents: TerminalAgent[];
  /** The active repo's identity path (the tab-store key + collapsed-pill label),
   *  or null before a repo opens. */
  terminalPath: string | null;
  /** Type an agent command + Enter into the active tab's shell. */
  runAgent: (command: string) => void;
  /** Clear the active tab's scrollback. */
  clearTerminal: () => void;
}

function canExecuteTerminalSafeShortcut(id: ShortcutId, event: KeyboardEvent): boolean {
  const { summary, missingRepo, openPaths, tabInfoByPath } = useRepo.getState();
  if (id === ShortcutId.ToggleTerminal) return Boolean(summary);
  const active = summary?.path ?? missingRepo?.path ?? null;
  if (!active) return false;
  const order = visualTabOrder(openPaths, tabInfoByPath, active);
  if (id === ShortcutId.RepoTabPrev || id === ShortcutId.RepoTabNext) {
    return order.length >= 2 && order.includes(active);
  }
  if (id === ShortcutId.RepoTabByIndex) {
    const digit = Number(event.code.slice(-1));
    const target = order[digit === 9 ? order.length - 1 : digit - 1];
    return Boolean(target && target !== active);
  }
  return false;
}

export function useTerminalPanes(): TerminalPanes {
  const hostRef = useRef<HTMLDivElement>(null);
  // Bump to re-render when a pane's `alive` flips (spawn resolved / shell exited)
  // — the panes live in the controller, so React needs a nudge to re-read them.
  const [, forceRender] = useReducer((n: number) => n + 1, 0);

  // One controller for the app session. Its view factory builds the real
  // xterm + mount element under the shared host; its io adapter is the PTY IPC.
  const controllerRef = useRef<PaneController | null>(null);
  if (!controllerRef.current) {
    const createView = (_cwd: string): PaneView => {
      const host = hostRef.current;
      if (!host) throw new Error("terminal host not mounted");
      const el = document.createElement("div");
      el.style.position = "absolute";
      el.style.inset = "0";
      // Style *attributes* survive CSP; xterm's injected <style> sheet does not.
      el.style.fontFamily = MONO_FONT;
      el.style.fontSize = `${TERMINAL_FONT_SIZE}px`;
      host.appendChild(el);

      const theme = xtermTheme(el);
      applyXtermThemeVars(el, theme);
      const term = new Terminal({
        // unicode.activeVersion is proposed API; required to select Unicode 11
        // widths so emoji occupy two cells, matching macOS Terminal / vscode.
        allowProposedApi: true,
        fontFamily: MONO_FONT,
        fontSize: TERMINAL_FONT_SIZE,
        lineHeight: 1.25,
        cursorBlink: true,
        scrollback: 5000,
        theme,
      });
      const unicode11 = new Unicode11Addon();
      term.loadAddon(unicode11);
      term.unicode.activeVersion = "11";
      const fit = new FitAddon();
      term.loadAddon(fit);
      // Let terminal-safe GitLane shortcuts bubble out of xterm to the document
      // dispatcher only when GitLane can actually execute the matched command;
      // otherwise (e.g. Ctrl+3 with only two tabs open, Ctrl+C, or non-US
      // Ctrl+Shift producing `_`/`@`) keep the keystroke in xterm/PTY.
      term.attachCustomKeyEventHandler((event) => {
        if (event.type !== "keydown") return true;
        const ui = useUi.getState();
        if (overlayOpen(ui)) return true;
        const matched = matchTerminalSafeShortcut(event, isMac, ui.shortcutOverrides);
        if (!matched) return true;
        return !canExecuteTerminalSafeShortcut(matched, event);
      });
      term.open(el);
      try {
        fit.fit();
      } catch {
        /* container hidden — the resize observer re-fits once it has layout */
      }
      return {
        term,
        el,
        fit: () => fit.fit(),
        applyTheme: () => {
          const next = xtermTheme(el);
          applyXtermThemeVars(el, next);
          term.options.theme = next;
        },
        paste: (text) => term.paste(text),
        bracketedPaste: () => term.modes.bracketedPasteMode,
        clear: () => term.clear(),
        // ConPTY shows the cursor parked at the repaint origin between its
        // per-frame write bursts, which xterm renders as a cursor jumping
        // through redrawn text while a TUI animates — Windows only, so other
        // platforms keep their rendering untouched (see streamCursorGuard.ts).
        streamCursor: isWindows
          ? new StreamCursorGuard((seq) => term.write(seq))
          : undefined,
      };
    };
    controllerRef.current = new PaneController(
      {
        spawn: (spawnCwd, cols, rows) => api.ptySpawn(spawnCwd, cols, rows),
        write: (sessionId, data) => api.ptyWrite(sessionId, data),
        kill: (sessionId) => api.ptyKill(sessionId),
        // Resize failures are non-input noise (they race normal shell exits);
        // the controller swallows them deliberately (see `refit`).
        resize: (sessionId, cols, rows) => api.ptyResize(sessionId, cols, rows),
      },
      createView,
      forceRender,
    );
  }
  const controller = controllerRef.current;

  const terminalView = useUi((s) => s.terminalView);
  const terminalExpanded = useUi((s) => s.terminalExpanded);
  const theme = useResolvedTheme();
  const summary = useRepo((s) => s.summary);
  // Terminal identity = the repo's open path (matches `openPaths` and the tab
  // store key, so `closeRepoTerminals` lines up); the shell's working directory
  // is `workdir` (falling back to path). Tabs/panes key by identity, shells spawn
  // in the working dir.
  const repoKey = summary?.path ?? null;
  const cwd = summary?.workdir ?? summary?.path ?? null;

  const byRepo = useTerminals((s) => s.byRepo);
  const ensureTab = useTerminals((s) => s.ensureTab);
  const agentsRaw = useTerminalAgents((s) => s.agents);

  const activeTabId = repoKey ? (byRepo[repoKey]?.activeId ?? null) : null;
  const activePane = activeTabId ? (controller.get(activeTabId) ?? null) : null;
  const alive = activePane?.alive ?? false;

  const ptyEventsReady = usePtyEvents(controller);
  usePaneReconciler({
    controller,
    hostRef,
    byRepo,
    activeTabId,
    repoKey,
    cwd,
    terminalView,
    terminalExpanded,
    theme,
    ptyEventsReady,
    ensureTab,
  });

  // ── Agents (shared with Settings; `TerminalLayer` loads them) ────────────
  const agents = selectEnabledAgents(agentsRaw);

  const runAgent = (command: string) => {
    if (!activeTabId) return;
    // The controller surfaces a dead pane or a failed write in the terminal
    // itself (GL-176) — the command must never look accepted when it wasn't.
    // Submit with a carriage return, not a bare LF: `\r` is what the Enter key
    // sends and is required on Windows ConPTY (cmd.exe / PowerShell), where a
    // lone `\n` types the command but never runs it; Unix PTYs map CR->LF via
    // the ICRNL line discipline, so `\r` works everywhere.
    void controller.write(activeTabId, new TextEncoder().encode(`${command}\r`));
    controller.get(activeTabId)?.view.term.focus();
  };

  const clearTerminal = () => {
    if (activeTabId) controller.get(activeTabId)?.view.clear();
  };

  useTerminalInjection({ controller, repoKey });

  return { hostRef, alive, agents, terminalPath: repoKey, runAgent, clearTerminal };
}
