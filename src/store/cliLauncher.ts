// Shared frontend state for the installable `gitlane` CLI launcher. Keeps
// Settings → General and out-of-band macOS app menu installs synchronized.

import { create } from "zustand";
import { api, type CliLauncherStatus } from "@/lib/api";
import { requestLease } from "./requestLease";

export interface CliLauncherStoreState {
  status: CliLauncherStatus | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  /** Inspect live CLI launcher status from Rust. */
  load: () => Promise<void>;
  /** Install or update the GitLane-owned CLI launcher. */
  install: () => Promise<void>;
  /** Uninstall the GitLane-owned CLI launcher. */
  uninstall: () => Promise<void>;
  /** Apply a refreshed status pushed over `CLI_LAUNCHER_CHANGED`. */
  applyStatus: (status: CliLauncherStatus) => void;
}

const readLease = requestLease();
const mutationLease = requestLease();
let activeMutations = 0;
let externalEventDuringMutation = false;

export const useCliLauncher = create<CliLauncherStoreState>()((set, get) => {
  const runMutation = async (run: () => Promise<CliLauncherStatus>) => {
    const token = mutationLease.claim();
    readLease.claim();
    activeMutations += 1;
    externalEventDuringMutation = false;
    set({ busy: true, loading: false, error: null });

    let mutationError: string | null = null;
    let mutationStatus: CliLauncherStatus | null = null;
    try {
      try {
        mutationStatus = await run();
      } catch (e) {
        mutationError = String(e instanceof Error ? e.message : e);
      }

      if (!mutationLease.isCurrent(token)) return;

      if (externalEventDuringMutation) {
        // An out-of-band CLI_LAUNCHER_CHANGED event arrived while this mutation
        // was in flight; reconcile against Rust's authoritative post-lock state.
        // Claim a read token so any newer event arriving mid-reconciliation
        // invalidates this snapshot instead of being overwritten by it.
        const reconcileToken = readLease.claim();
        try {
          const live = await api.cliLauncherStatus();
          if (mutationLease.isCurrent(token) && readLease.isCurrent(reconcileToken)) {
            set({ status: live, error: mutationError });
          } else if (mutationLease.isCurrent(token) && mutationError !== null) {
            set({ error: mutationError });
          }
        } catch (e) {
          if (mutationLease.isCurrent(token)) {
            set({ error: mutationError ?? String(e instanceof Error ? e.message : e) });
          }
        }
      } else if (mutationError !== null) {
        set({ error: mutationError });
      } else if (mutationStatus !== null) {
        set({ status: mutationStatus, error: null });
      }
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
      if (activeMutations === 0) {
        set({ busy: false });
      }
    }
  };

  return {
    status: null,
    loading: false,
    busy: false,
    error: null,

    load: async () => {
      if (get().busy) return;
      const token = readLease.claim();
      set({ loading: true });
      try {
        const status = await api.cliLauncherStatus();
        if (readLease.isCurrent(token) && !get().busy) {
          set({ status, error: null });
        }
      } catch (e) {
        if (readLease.isCurrent(token) && !get().busy) {
          set({ error: String(e instanceof Error ? e.message : e) });
        }
      } finally {
        if (readLease.isCurrent(token)) {
          set({ loading: false });
        }
      }
    },

    install: () => runMutation(() => api.cliLauncherInstall()),

    uninstall: () => runMutation(() => api.cliLauncherUninstall()),

    applyStatus: (status) => {
      readLease.claim();
      if (activeMutations > 0) {
        externalEventDuringMutation = true;
        set({ status, loading: false });
        return;
      }
      // Preserve any existing mutation error across status-only notifications;
      // errors clear on a new explicit operation or confirmed successful load/mutation.
      set({ status, loading: false, busy: false });
    },
  };
});
