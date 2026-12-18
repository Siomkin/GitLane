// Shared frontend state for the installable `gitlane` CLI launcher in
// Settings → AI Agents → Open from CLI & AI agents.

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
}

const readLease = requestLease();
const mutationLease = requestLease();
let activeMutations = 0;

export const useCliLauncher = create<CliLauncherStoreState>()((set, get) => {
  const runMutation = async (run: () => Promise<CliLauncherStatus>) => {
    const token = mutationLease.claim();
    readLease.claim();
    activeMutations += 1;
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

      if (mutationError !== null) {
        // Refresh live disk status on failure (e.g. a newly created unmanaged
        // file switched the state to `conflict`) while surfacing the error.
        const reconcileToken = readLease.claim();
        try {
          const live = await api.cliLauncherStatus();
          if (!mutationLease.isCurrent(token)) return;
          if (readLease.isCurrent(reconcileToken)) {
            set({ status: live, error: mutationError });
          } else {
            set({ error: mutationError });
          }
        } catch {
          if (mutationLease.isCurrent(token)) {
            set({ error: mutationError });
          }
        }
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
  };
});
