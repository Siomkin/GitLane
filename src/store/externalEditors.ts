// The user-configurable external-editor list. The Rust config file
// (`external-editors.json` in the app data dir) is the source of truth; this
// store is the shared frontend cache so file context menus and Settings stay in
// sync after a save. `lastUsedEditorId` is persisted in `localStorage` so opening
// a file never rewrites `external-editors.json`.

import { create } from "zustand";
import { api, type EditorProbeResult, type ExternalEditor } from "@/lib/api";
import { requestLease } from "./requestLease";

export const LAST_EXTERNAL_EDITOR_KEY = "gitlane:lastExternalEditorId";

function readLastUsedEditorId(): string | null {
  try {
    return localStorage.getItem(LAST_EXTERNAL_EDITOR_KEY);
  } catch {
    return null;
  }
}

function writeLastUsedEditorId(editorId: string): void {
  try {
    localStorage.setItem(LAST_EXTERNAL_EDITOR_KEY, editorId);
  } catch {
    /* ignore quota / unavailable */
  }
}

/** Enabled, available external editors in display order, with `lastUsedEditorId`
 *  promoted to the front when present among the available choices. */
export function getAvailableEditors(
  editors: readonly ExternalEditor[],
  lastUsedEditorId: string | null,
): ExternalEditor[] {
  const available = editors.filter((editor) => editor.enabled && editor.available);
  if (!lastUsedEditorId) return available;
  const idx = available.findIndex((editor) => editor.id === lastUsedEditorId);
  if (idx <= 0) return available;
  const lastUsed = available[idx];
  return [lastUsed, ...available.slice(0, idx), ...available.slice(idx + 1)];
}

export interface ExternalEditorsState {
  editors: ExternalEditor[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  lastUsedEditorId: string | null;
  /** Load (or reload) editors from the backend. Idempotent while in flight. */
  load: () => Promise<void>;
  /** Replace the full list, then reload so `available` / `resolvedPath` are freshly probed. */
  save: (editors: ExternalEditor[]) => Promise<void>;
  /** Reset to the shipped defaults (writes through to the config file). */
  reset: () => Promise<void>;
  /** Probe whether a single command template's executable resolves locally. */
  probe: (command: string) => Promise<EditorProbeResult>;
  /** Record `editorId` as the most recently used external editor. */
  recordLastUsed: (editorId: string) => void;
}

const lease = requestLease();
// Serialize `save` and `reset` across the shared store so overlapping writes
// (e.g. after closing and reopening Settings while a write is pending) execute
// in strict FIFO order on both disk and the frontend cache.
let writeQueue: Promise<void> = Promise.resolve();
let loadInFlight = false;

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export const useExternalEditors = create<ExternalEditorsState>()((set) => ({
  editors: [],
  loading: false,
  loaded: false,
  error: null,
  lastUsedEditorId: readLastUsedEditorId(),

  load: async () => {
    if (loadInFlight) return;
    loadInFlight = true;
    const token = lease.claim();
    set({ loading: true });
    try {
      const editors = await api.externalEditorsGet();
      if (lease.isCurrent(token)) set({ editors, loaded: true, error: null });
    } catch (e) {
      if (lease.isCurrent(token)) {
        set({ error: String(e instanceof Error ? e.message : e) });
      }
    } finally {
      loadInFlight = false;
      if (lease.isCurrent(token)) set({ loading: false });
    }
  },

  save: (editors) =>
    enqueueWrite(async () => {
      await api.externalEditorsSet(editors);
      // Reload so each editor's `available` / `resolvedPath` reflects the just-saved
      // command, and claim a fresh read lease when publishing so any load started
      // before or during the write cannot overwrite it.
      const fresh = await api.externalEditorsGet();
      lease.claim();
      set({ editors: fresh, loaded: true, error: null, loading: false });
    }),

  reset: () =>
    enqueueWrite(async () => {
      const editors = await api.externalEditorsReset();
      lease.claim();
      set({ editors, loaded: true, error: null, loading: false });
    }),

  probe: (command) => api.externalEditorProbe(command),

  recordLastUsed: (editorId) => {
    writeLastUsedEditorId(editorId);
    set({ lastUsedEditorId: editorId });
  },
}));
