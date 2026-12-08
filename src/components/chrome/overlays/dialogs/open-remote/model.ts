// Pure helpers for the open-remote dialog and the SSH connections settings
// (remote-ssh-repos): the connection form's validation and conversion, and
// the folder browser's path steps. No React, no IPC.

import type { SshConnection, SshEnvVar } from "@/lib/api";
import { i18n } from "@/lib/i18n";

/** The connection form as typed (remote-ssh-repos D11): `host` may carry a
 * user as `user@host`, like ssh's own destination. */
export interface ConnectionForm {
  name: string;
  host: string;
  port: string;
  identityFile: string;
  env: SshEnvVar[];
  initCommand: string;
}

export const EMPTY_FORM: ConnectionForm = {
  name: "",
  host: "",
  port: "",
  identityFile: "",
  env: [],
  initCommand: "",
};

// Bounds mirrored from Rust `src-tauri/src/remote/connections.rs`.
export const MAX_ENV_VARS = 64;
export const MAX_ENV_KEY_BYTES = 128;
export const MAX_ENV_VALUE_BYTES = 4096;
export const MAX_INIT_COMMAND_BYTES = 4096;
export const MAX_REMOTE_COMMAND_BYTES = 24 * 1024;

// `ssh` reads a leading `-` as an option; `@`, `:` and `/` belong to the
// origin's own syntax.
const WORD = /^[^\s@:/-][^\s@:/]*$/;
// Strict case-sensitive POSIX identifier (no leading/trailing whitespace).
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BOOTSTRAP_BOILERPLATE_BYTES = 512;
const WRAPPER_OVERHEAD_BYTES = 64;

const utf8Bytes = (value: string): number => new TextEncoder().encode(value).length;
const singleQuotedBytes = (value: string): number => utf8Bytes(value.replace(/'/g, "'\\''")) + 2;

/** Non-empty env rows (completely untouched blank rows are ignored until typed into). */
function activeEnvRows(env: readonly SshEnvVar[]): SshEnvVar[] {
  return env.filter((row) => row.key !== "" || row.value !== "");
}

/** `user@host` split at its last `@`. */
export function splitDestination(destination: string): { user: string | null; host: string } {
  const value = destination.trim();
  const at = value.lastIndexOf("@");
  return at === -1 ? { user: null, host: value } : { user: value.slice(0, at), host: value.slice(at + 1) };
}

export interface EnvRowProblem {
  field: "key" | "value";
  message: string;
}

/** Per-row validation problems for the env-var editor, aligned by index with `env`. */
export function envRowProblems(env: readonly SshEnvVar[]): (EnvRowProblem | null)[] {
  const seen = new Set<string>();
  return env.map((row) => {
    if (row.key === "" && row.value === "") return null;
    if (row.key === "") {
      return { field: "key", message: i18n.t("graph:dialogs.openRemote.validation.envKeyRequired") };
    }
    if (!ENV_KEY.test(row.key) || utf8Bytes(row.key) > MAX_ENV_KEY_BYTES) {
      return {
        field: "key",
        message: i18n.t("graph:dialogs.openRemote.validation.envKeyInvalid", { max: MAX_ENV_KEY_BYTES }),
      };
    }
    if (seen.has(row.key)) {
      return {
        field: "key",
        message: i18n.t("graph:dialogs.openRemote.validation.envKeyDuplicate", { key: row.key }),
      };
    }
    seen.add(row.key);
    if (/[\0\r\n]/.test(row.value)) {
      return {
        field: "value",
        message: i18n.t("graph:dialogs.openRemote.validation.envValueInvalid", { key: row.key }),
      };
    }
    if (utf8Bytes(row.value) > MAX_ENV_VALUE_BYTES) {
      return {
        field: "value",
        message: i18n.t("graph:dialogs.openRemote.validation.envValueTooLong", {
          key: row.key,
          max: MAX_ENV_VALUE_BYTES,
        }),
      };
    }
    return null;
  });
}

/** Why `env` can't be saved or tested, or null. Mirrors Rust validation. */
export function envProblem(env: readonly SshEnvVar[]): string | null {
  const rows = activeEnvRows(env);
  if (rows.length > MAX_ENV_VARS) {
    return i18n.t("graph:dialogs.openRemote.validation.envTooMany", { max: MAX_ENV_VARS });
  }
  const firstRow = envRowProblems(env).find((p): p is EnvRowProblem => p !== null);
  return firstRow?.message ?? null;
}

/** Why `initCommand` can't be saved or tested, or null. Mirrors Rust validation. */
export function initCommandProblem(initCommand: string): string | null {
  if (!initCommand.trim()) return null;
  if (initCommand.includes("\0")) {
    return i18n.t("graph:dialogs.openRemote.validation.initCommandInvalid");
  }
  if (utf8Bytes(initCommand) > MAX_INIT_COMMAND_BYTES) {
    return i18n.t("graph:dialogs.openRemote.validation.initCommandTooLong", { max: MAX_INIT_COMMAND_BYTES });
  }
  return null;
}

/** Conservative byte size of the base64-wrapped SSH bootstrap command, mirroring Rust's 24 KiB cap. */
export function estimatedRemoteCommandBytes(env: readonly SshEnvVar[], initCommand: string | null): number {
  const rows = activeEnvRows(env);
  const cmd = initCommand?.trim() ? initCommand : null;
  if (rows.length === 0 && !cmd) return 0;
  let scriptBytes = BOOTSTRAP_BOILERPLATE_BYTES;
  if (cmd) {
    scriptBytes += 6 + singleQuotedBytes(cmd);
  }
  for (const { key, value } of rows) {
    scriptBytes += 9 + utf8Bytes(key) + singleQuotedBytes(value);
  }
  return WRAPPER_OVERHEAD_BYTES + Math.ceil(scriptBytes / 3) * 4;
}

function remoteCommandProblem(env: readonly SshEnvVar[], initCommand: string): string | null {
  if (estimatedRemoteCommandBytes(env, initCommand) > MAX_REMOTE_COMMAND_BYTES) {
    return i18n.t("graph:dialogs.openRemote.validation.remoteCommandTooLong");
  }
  return null;
}

function nonRequiredFieldProblem(form: ConnectionForm): string | null {
  const { user, host } = splitDestination(form.host);
  if (form.host.trim() && (!host || !WORD.test(host) || (user !== null && !WORD.test(user)))) {
    return i18n.t("graph:dialogs.openRemote.validation.hostInvalid");
  }
  const port = form.port.trim();
  if (port && !(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) {
    return i18n.t("graph:dialogs.openRemote.validation.portInvalid");
  }
  const key = form.identityFile.trim();
  if (key && (key.startsWith("-") || !(key.startsWith("/") || key.startsWith("~/") || /^[A-Za-z]:[\\/]/.test(key)))) {
    return i18n.t("graph:dialogs.openRemote.validation.keyPathInvalid");
  }
  return envProblem(form.env) ?? initCommandProblem(form.initCommand) ?? remoteCommandProblem(form.env, form.initCommand);
}

/** Why the form can't be saved or tested, or null. The backend checks again. */
export function formProblem(form: ConnectionForm, { needName }: { needName: boolean }): string | null {
  const { user, host } = splitDestination(form.host);
  if (needName && !form.name.trim()) return i18n.t("graph:dialogs.openRemote.validation.nameRequired");
  if (!host) return i18n.t("graph:dialogs.openRemote.validation.hostRequired");
  if (!WORD.test(host) || (user !== null && !WORD.test(user))) {
    return i18n.t("graph:dialogs.openRemote.validation.hostInvalid");
  }
  return nonRequiredFieldProblem(form);
}

/** Validation message to surface inline: shows field errors immediately (even
 * before `name` is typed), and shows missing required fields when editing or
 * once a name has been entered. */
export function visibleFormProblem(form: ConnectionForm, { editing }: { editing: boolean }): string | null {
  const fieldError = nonRequiredFieldProblem(form);
  if (fieldError) return fieldError;
  if (editing || form.name.trim()) return formProblem(form, { needName: true });
  return null;
}

/** The saved-connection shape of a valid form. */
export function connectionOf(form: ConnectionForm): SshConnection {
  const { user, host } = splitDestination(form.host);
  const env = activeEnvRows(form.env).map(({ key, value }) => ({ key, value }));
  const initCommand = form.initCommand.trim() ? form.initCommand : null;
  return {
    name: form.name.trim(),
    host,
    user,
    port: form.port.trim() ? Number(form.port.trim()) : null,
    identityFile: form.identityFile.trim() || null,
    env,
    initCommand,
  };
}

/** The form showing `connection`, for editing. */
export function formOf(connection: SshConnection): ConnectionForm {
  return {
    name: connection.name,
    host: connection.user ? `${connection.user}@${connection.host}` : connection.host,
    port: connection.port ? String(connection.port) : "",
    identityFile: connection.identityFile ?? "",
    env: connection.env.map(({ key, value }) => ({ key, value })),
    initCommand: connection.initCommand ?? "",
  };
}

/** Concise summary indicators for a saved connection's agent env and init command. */
export function connectionBadges(connection: Pick<SshConnection, "env" | "initCommand">): string[] {
  const badges: string[] = [];
  if (connection.env.length > 0) {
    badges.push(i18n.t("graph:dialogs.openRemote.badgeEnvCount", { count: connection.env.length }));
  }
  if (connection.initCommand) {
    badges.push(i18n.t("graph:dialogs.openRemote.badgeInitCommand"));
  }
  return badges;
}

/** Why a typed server path can't be opened, or null: it must be absolute. */
export function pathProblem(path: string): string | null {
  if (!path) return null;
  if (!path.startsWith("/") || path.startsWith("/~"))
    return i18n.t("graph:dialogs.openRemote.validation.pathNotAbsolute");
  return null;
}

/** `dir`'s parent, stopping at `/`. */
export function parentOf(dir: string): string {
  const trimmed = dir.replace(/\/+$/, "");
  const slash = trimmed.lastIndexOf("/");
  return slash <= 0 ? "/" : trimmed.slice(0, slash);
}

/** `name` inside `dir`. */
export function childOf(dir: string, name: string): string {
  return `${dir.replace(/\/+$/, "")}/${name}`;
}

/** Breadcrumb steps for `dir`: `/`, then each ancestor down to `dir`. */
export function crumbsOf(dir: string): { label: string; path: string }[] {
  const parts = dir.split("/").filter(Boolean);
  return [
    { label: "/", path: "/" },
    ...parts.map((label, i) => ({ label, path: `/${parts.slice(0, i + 1).join("/")}` })),
  ];
}
