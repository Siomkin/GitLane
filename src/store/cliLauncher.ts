// Shared frontend state for the installable `gitlane` CLI launcher. Keeps
// Settings → AI Agents and out-of-band macOS app menu installs synchronized.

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
  /** Apply a refreshed status pushed over `CLI_LAUNCHER_CHANGED`. Pass
   *  `clearError = true` when the out-of-band install succeeded. */
  applyStatus: (status: CliLauncherStatus, clearError?: boolean) => void;
}

const MUTATION_KIND = {
  Install: "install",
  Uninstall: "uninstall",
} as const;

type MutationKind = (typeof MUTATION_KIND)[keyof typeof MUTATION_KIND];

const readLease = requestLease();
const mutationLease = requestLease();
let activeMutations = 0;
let externalEventDuringMutation = false;
let externalSuccessDuringMutation = false;

export const useCliLauncher = create<CliLauncherStoreState>()((set, get) => {
  const runMutation = async (
    kind: MutationKind,
    run: () => Promise<CliLauncherStatus>,
  ) => {
    const token = mutationLease.claim();
    readLease.claim();
    activeMutations += 1;
    externalEventDuringMutation = false;
    externalSuccessDuringMutation = false;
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

      if (externalEventDuringMutation || mutationError !== null) {
        // Either an out-of-band CLI_LAUNCHER_CHANGED event arrived mid-flight
        // or the mutation failed (e.g. a newly created conflicting file on
        // disk); reconcile against Rust's authoritative post-lock state.
        // Claim a read token so any newer event arriving mid-reconciliation
        // invalidates this snapshot instead of being overwritten by it.
        const reconcileToken = readLease.claim();
        try {
          const live = await api.cliLauncherStatus();
          if (!mutationLease.isCurrent(token)) return;
          const nextError =
            kind === MUTATION_KIND.Install && externalSuccessDuringMutation
              ? null
              : mutationError;
          if (readLease.isCurrent(reconcileToken)) {
            set({ status: live, error: nextError });
          } else if (nextError !== null) {
            set({ error: nextError });
          }
        } catch (e) {
          if (!mutationLease.isCurrent(token)) return;
          const nextError =
            kind === MUTATION_KIND.Install && externalSuccessDuringMutation
              ? null
              : mutationError;
          if (nextError !== null) {
            set({ error: nextError });
          } else if (readLease.isCurrent(reconcileToken)) {
            set({ error: String(e instanceof Error ? e.message : e) });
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

    install: () => runMutation(MUTATION_KIND.Install, () => api.cliLauncherInstall()),

    uninstall: () => runMutation(MUTATION_KIND.Uninstall, () => api.cliLauncherUninstall()),

    applyStatus: (status, clearError = false) => {
      readLease.claim();
      if (activeMutations > 0) {
        externalEventDuringMutation = true;
        if (clearError) {
          externalSuccessDuringMutation = true;
        }
        set(
          clearError
            ? { status, loading: false, error: null }
            : { status, loading: false },
        );
        return;
      }
      // Clear any prior error when an out-of-band menu install succeeds; keep
      // existing errors across status-only refreshes after a failure.
      set(
        clearError
          ? { status, loading: false, busy: false, error: null }
          : { status, loading: false, busy: false },
      );
    },
  };
});
