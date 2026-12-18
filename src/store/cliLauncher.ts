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

const lease = requestLease();

export const useCliLauncher = create<CliLauncherStoreState>()((set) => ({
  status: null,
  loading: false,
  busy: false,
  error: null,

  load: async () => {
    const token = lease.claim();
    set({ loading: true });
    try {
      const status = await api.cliLauncherStatus();
      if (lease.isCurrent(token)) {
        set({ status, error: null });
      }
    } catch (e) {
      if (lease.isCurrent(token)) {
        set({ error: String(e instanceof Error ? e.message : e) });
      }
    } finally {
      if (lease.isCurrent(token)) {
        set({ loading: false });
      }
    }
  },

  install: async () => {
    const token = lease.claim();
    set({ busy: true, error: null });
    try {
      const status = await api.cliLauncherInstall();
      if (lease.isCurrent(token)) {
        set({ status, error: null });
      }
    } catch (e) {
      if (lease.isCurrent(token)) {
        set({ error: String(e instanceof Error ? e.message : e) });
      }
    } finally {
      if (lease.isCurrent(token)) {
        set({ busy: false });
      }
    }
  },

  uninstall: async () => {
    const token = lease.claim();
    set({ busy: true, error: null });
    try {
      const status = await api.cliLauncherUninstall();
      if (lease.isCurrent(token)) {
        set({ status, error: null });
      }
    } catch (e) {
      if (lease.isCurrent(token)) {
        set({ error: String(e instanceof Error ? e.message : e) });
      }
    } finally {
      if (lease.isCurrent(token)) {
        set({ busy: false });
      }
    }
  },

  applyStatus: (status) => {
    lease.claim();
    set({ status, error: null, loading: false, busy: false });
  },
}));
