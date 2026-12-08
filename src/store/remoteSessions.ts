// Each remote host's SSH session (remote-ssh-repos), keyed by its origin
// (`ssh://[user@]host[:port]`): connecting, installing GitLane's agent (with
// progress), connected, failed (with why), or disconnected. Fed by the
// `remote-session-changed` listener in `useRemoteSessionEvents`; the open dialog
// connects and reads SSH config hosts through its actions. A leaf store: no
// other store.

import { create } from "zustand";
import { REMOTE_LOCATOR_PREFIX } from "@/lib/paths";
import {
  api,
  type DirectoryEntry,
  type ForgeServerLogin,
  type SshConnection,
  type SshEnvVar,
  type RemoteHost,
  type RemoteSessionEvent,
  type SshPromptEvent,
} from "@/lib/api";

export type RemoteSession = Omit<RemoteSessionEvent, "origin">;

interface RemoteSessionsState {
  byOrigin: Record<string, RemoteSession>;
  /** Concrete `Host` names from `~/.ssh/config`, for the open dialog. */
  sshHosts: string[];
  /** Saved SSH connections, sorted by name (Rust owns the file). */
  connections: SshConnection[];
  loadConnections: () => Promise<void>;
  /** Save (or, with `previousOrigin`, edit) a connection; rejects with why not. */
  saveConnection: (previousOrigin: string | null, connection: SshConnection) => Promise<void>;
  deleteConnection: (origin: string) => Promise<void>;
  /** `ssh` questions waiting on the user, oldest first. The answer is never
   * kept here: it goes straight to `answerSshPrompt`. */
  prompts: SshPromptEvent[];
  /** Queue a question from `ssh-prompt` (once per id). */
  addPrompt: (prompt: SshPromptEvent) => void;
  /** Queue the questions still waiting in the backend: after a reload, the
   * `ssh-prompt` events that announced them are gone. */
  loadPrompts: () => Promise<void>;
  /** Answer (or, with `null`, cancel) question `id` and drop it from the queue. */
  answerPrompt: (id: number, answer: string | null) => Promise<void>;
  /** Record a host's latest session event. */
  apply: (event: RemoteSessionEvent) => void;
  /** Read `~/.ssh/config` hosts. Best effort: a failure leaves the list empty. */
  loadSshHosts: () => Promise<void>;
  /** Connect to `locator`'s host, installing the agent first if needed.
   * Rejects with the classified `CommandError` when the host can't be used. */
  connect: (locator: string) => Promise<RemoteHost>;
  /** Disconnect `origin`'s live session (preserving open tabs for reconnect). */
  disconnect: (origin: string) => Promise<void>;
  /** Origins currently running an explicit reconnect (suppresses the
   * `disconnected` event's automatic bounce in `useRemoteSessionEvents`). */
  reconnectingOrigins: Record<string, boolean>;
  /** Disconnect `origin`'s live session and open a fresh one with saved settings. */
  reconnect: (origin: string) => Promise<RemoteHost>;
  /** Test a connection form's values on a connection of its own. */
  testConnection: (
    locator: string,
    identityFile: string | null,
    env: SshEnvVar[],
    initCommand: string | null,
  ) => Promise<RemoteHost>;
  /** End `origin`'s session when no open tab uses it: a test, or an open
   * dialog closed without opening a repository, mustn't leave one running.
   * `openPaths` is passed in: this leaf store can't read the repo store. */
  releaseUnused: (origin: string, openPaths: readonly string[]) => Promise<void>;
  /** The sub-folders of a folder on a connected host (`ssh://host/dir`), for
   * the open dialog's folder browser. */
  listDirectory: (locator: string) => Promise<DirectoryEntry[]>;
  /** The server's forge CLI login per remote repository (`ssh://…` path): who
   * its pull requests run as, or what to run there when it is missing. */
  serverLogins: Record<string, ForgeServerLogin>;
  /** Ask the server, once per connect: skipped while an answer is held or a
   * request is in flight, unless `force` (a user's Retry). Best effort: a
   * failure keeps the last answer. */
  loadServerLogin: (path: string, force?: boolean) => Promise<void>;
}

/** In-flight `forge_server_login` per repository: each runs several gh calls
 * on the server, so concurrent askers share one. */
const serverLoginRequests = new Map<string, Promise<void>>();

export const useRemoteSessions = create<RemoteSessionsState>((set) => ({
  byOrigin: {},
  sshHosts: [],
  connections: [],
  loadConnections: async () => {
    const connections = await api.listSshConnections().catch(() => null);
    if (connections) set({ connections });
  },
  saveConnection: async (previousOrigin, connection) => {
    set({ connections: await api.saveSshConnection(previousOrigin, connection) });
  },
  deleteConnection: async (origin) => {
    set({ connections: await api.deleteSshConnection(origin) });
  },
  prompts: [],
  addPrompt: (prompt) =>
    set((state) =>
      state.prompts.some((p) => p.id === prompt.id) ? state : { prompts: [...state.prompts, prompt] },
    ),
  loadPrompts: async () => {
    const pending = await api.listSshPrompts().catch(() => []);
    for (const prompt of pending) useRemoteSessions.getState().addPrompt(prompt);
  },
  answerPrompt: async (id, answer) => {
    set((state) => ({ prompts: state.prompts.filter((p) => p.id !== id) }));
    await api.answerSshPrompt(id, answer);
  },
  apply: ({ origin, ...session }) =>
    set((state) => ({
      byOrigin: { ...state.byOrigin, [origin]: session },
      // A host that is no longer connected is asked again when it reconnects.
      serverLogins:
        session.state === "connected"
          ? state.serverLogins
          : Object.fromEntries(Object.entries(state.serverLogins).filter(([path]) => !path.startsWith(`${origin}/`))),
    })),
  loadSshHosts: async () => {
    const sshHosts = await api.listSshHosts().catch(() => []);
    set({ sshHosts });
  },
  connect: (locator) => api.remoteConnect(locator),
  disconnect: (origin) => api.remoteDisconnect(`${origin}/`),
  reconnectingOrigins: {},
  reconnect: async (origin) => {
    set((s) => ({ reconnectingOrigins: { ...s.reconnectingOrigins, [origin]: true } }));
    try {
      await api.remoteDisconnect(`${origin}/`);
      return await api.remoteConnect(`${origin}/`);
    } finally {
      set((s) => {
        const { [origin]: _, ...rest } = s.reconnectingOrigins;
        return { reconnectingOrigins: rest };
      });
    }
  },
  testConnection: (locator, identityFile, env, initCommand) =>
    api.testSshConnection(locator, identityFile, env, initCommand),
  releaseUnused: async (origin, openPaths) => {
    if (openPaths.some((p) => p.startsWith(`${origin}/`))) return;
    await api.remoteDisconnect(`${origin}/`).catch(() => undefined);
  },
  listDirectory: (locator) => api.listDirectory(locator),
  serverLogins: {},
  loadServerLogin: (path, force = false) => {
    const pending = serverLoginRequests.get(path);
    if (pending) return pending;
    if (!force && useRemoteSessions.getState().serverLogins[path]) return Promise.resolve();
    const request = api
      .forgeServerLogin(path)
      .then((login) => set((s) => ({ serverLogins: { ...s.serverLogins, [path]: login } })))
      .catch(() => {
        // The connection dropped mid-probe; the tab's own state reports that.
      })
      .finally(() => serverLoginRequests.delete(path));
    serverLoginRequests.set(path, request);
    return request;
  },
}));

/** Selector: the server's forge login for remote repository `path`, once known. */
export const serverLoginOf =
  (path: string) =>
  (state: RemoteSessionsState): ForgeServerLogin | undefined =>
    state.serverLogins[path];

/** Selector: the session for `origin`, if one has been reported. */
export const remoteSessionOf =
  (origin: string) =>
  (state: RemoteSessionsState): RemoteSession | undefined =>
    state.byOrigin[origin];

/** `ssh://[user@]host[:port]` of a saved connection, the same way Rust's
 * `Locator::origin` spells it. */
export function connectionOrigin({ host, user, port }: Pick<SshConnection, "host" | "user" | "port">): string {
  const bracketed = host.includes(":") ? `[${host}]` : host;
  return `${REMOTE_LOCATOR_PREFIX}${user ? `${user}@` : ""}${bracketed}${port ? `:${port}` : ""}`;
}

/** Selector: the saved connection for `origin`, if any. */
export const connectionFor =
  (origin: string) =>
  (state: RemoteSessionsState): SshConnection | undefined =>
    state.connections.find((c) => connectionOrigin(c) === origin);

