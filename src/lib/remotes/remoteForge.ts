// Pure per-remote forge override, port-preserving authority, and Web/API URL
// helpers shared by Repository → Remotes, ProviderIndicator, and Accounts.
// Kept separate from `src/lib/remotes/remotes.ts` to respect the file-size ceiling.

import { ForgeKind } from "@/lib/api/git/types/repo";
import { detectRemoteUrl, type RemoteProvider, type RemoteUrlInfo } from "./remotes";

export type ForgeOverrideKey =
  | typeof ForgeKind.GitHub
  | typeof ForgeKind.GitLab
  | typeof ForgeKind.Bitbucket
  | typeof ForgeKind.Gitea
  | typeof ForgeKind.Forgejo
  | typeof ForgeKind.AzureDevOps;

export const FORGE_OVERRIDE_KEYS: readonly ForgeOverrideKey[] = [
  ForgeKind.GitHub,
  ForgeKind.GitLab,
  ForgeKind.Bitbucket,
  ForgeKind.Gitea,
  ForgeKind.Forgejo,
  ForgeKind.AzureDevOps,
] as const;

export interface EffectiveRemoteInfo extends RemoteUrlInfo {
  /** Hostname with explicit port preserved when available (HTTP(S) remote or
   * Web URL override), for display chips and keychain authority matching. */
  displayHost: string | null;
  /** Resolved HTTP(S) Web/API base URL without trailing slash, or null when no
   * host can be derived. */
  webRoot: string | null;
  /** Whether the forge provider came from an explicit `.git/config` override. */
  isForgeOverridden: boolean;
}

export type WebUrlValidation =
  | { ok: true; normalized: string | null }
  | { ok: false; errorKey: "scheme" | "credentials" | "queryOrFragment" | "invalid" };

/** Map a stored `.git/config` `gitlaneForge` key to `RemoteProvider`. */
export function remoteProviderFromOverride(override: string | null | undefined): RemoteProvider | null {
  const key = override?.trim().toLowerCase();
  if (!key) return null;
  if (key === ForgeKind.AzureDevOps) return "azure";
  if (
    key === ForgeKind.GitHub ||
    key === ForgeKind.GitLab ||
    key === ForgeKind.Bitbucket ||
    key === ForgeKind.Gitea ||
    key === ForgeKind.Forgejo
  ) {
    return key;
  }
  return null;
}

/** Validate an optional HTTP(S) Web/API base URL override before saving or probing. */
export function validateWebUrlOverride(raw: string): WebUrlValidation {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, normalized: null };
  if (/[\s\\\u0000-\u001f\u007f]/.test(trimmed)) return { ok: false, errorKey: "invalid" };
  if (trimmed.includes("?") || trimmed.includes("#")) {
    return { ok: false, errorKey: "queryOrFragment" };
  }
  const schemeMatch = trimmed.match(/^(https?):\/\/(.+)$/i);
  if (!schemeMatch) return { ok: false, errorKey: "scheme" };
  const scheme = schemeMatch[1].toLowerCase();
  const rest = schemeMatch[2];
  const slashIdx = rest.indexOf("/");
  const authority = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
  const pathPart = slashIdx >= 0 ? rest.slice(slashIdx).replace(/\/+$/, "") : "";
  if (!authority) return { ok: false, errorKey: "invalid" };
  if (authority.includes("@")) return { ok: false, errorKey: "credentials" };
  if (
    pathPart &&
    pathPart
      .slice(1)
      .split("/")
      .some((seg) => seg === "" || seg === "." || seg === "..")
  ) {
    return { ok: false, errorKey: "invalid" };
  }

  try {
    const parsed = new URL(`${scheme}://${authority}${pathPart}`);
    if (parsed.username || parsed.password) return { ok: false, errorKey: "credentials" };
    if (parsed.port) {
      const portNum = Number(parsed.port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return { ok: false, errorKey: "invalid" };
      }
    }
    const hostPort = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    return { ok: true, normalized: `${scheme}://${hostPort.toLowerCase()}${pathPart}` };
  } catch {
    return { ok: false, errorKey: "invalid" };
  }
}

/** Extract lowercase `host[:port]` authority from a validated HTTP(S) URL. */
export function authorityFromHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    return parsed.port ? `${host}:${parsed.port}` : host;
  } catch {
    return null;
  }
}

/** Normalize user-entered host input (`host`, `host:port`, or a full
 * `http(s)://host[:port][/path]` URL) into the lowercase `host[:port]`
 * authority used as the OS keychain and git-credential host key. */
export function normalizeCredentialHost(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    return authorityFromHttpUrl(trimmed) ?? "";
  }
  return trimmed.replace(/[/?#].*$/, "").toLowerCase();
}

function giteaHttpSubpath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    const trimmedPath = parsed.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    if (!trimmedPath) return "";
    const segments = trimmedPath.split("/");
    if (
      segments.length <= 2 ||
      segments.some((segment) => !segment || segment === "." || segment === "..")
    ) {
      return "";
    }
    return `/${segments.slice(0, -2).join("/")}`;
  } catch {
    return "";
  }
}

function defaultWebRoot(
  rawUrl: string,
  info: Pick<RemoteUrlInfo, "ssh" | "credentialHost" | "host">,
  includeGiteaSubpath: boolean,
): string | null {
  if (!info.ssh && info.credentialHost) {
    const scheme = rawUrl.trim().toLowerCase().startsWith("http://") ? "http" : "https";
    const subpath = includeGiteaSubpath ? giteaHttpSubpath(rawUrl) : "";
    return `${scheme}://${info.credentialHost}${subpath}`;
  }
  return info.host ? `https://${info.host}` : null;
}

/** Derive the candidate Gitea/Forgejo HTTP(S) probe root from a raw remote URL,
 * including any reverse-proxy subpath preceding `owner/repo`, independent of
 * whether the remote is already classified as Gitea or Forgejo. */
export function giteaProbeRoot(rawUrl: string): string | null {
  return defaultWebRoot(rawUrl, detectRemoteUrl(rawUrl), true);
}

/** Compute effective remote metadata combining raw URL parsing with `.git/config`
 * `forgeOverride` and `webUrlOverride`. */
export function effectiveRemoteInfo(remote: {
  fetchUrl: string;
  pushUrl: string;
  forgeOverride?: string | null;
  webUrlOverride?: string | null;
}): EffectiveRemoteInfo {
  const rawUrl = remote.pushUrl || remote.fetchUrl;
  const info = detectRemoteUrl(rawUrl);
  const overrideProvider = remoteProviderFromOverride(remote.forgeOverride);
  const provider = overrideProvider ?? info.provider;
  const webCheck = validateWebUrlOverride(remote.webUrlOverride ?? "");
  const webOverride = webCheck.ok ? webCheck.normalized : null;

  const overrideAuthority = authorityFromHttpUrl(webOverride);
  const httpAuthority = !info.ssh ? info.credentialHost : null;
  const displayHost = overrideAuthority ?? httpAuthority ?? info.host;
  const webRoot =
    webOverride ?? defaultWebRoot(rawUrl, info, provider === "gitea" || provider === "forgejo");

  return {
    ...info,
    provider,
    // Keep the git transport URL's own credentialHost intact so transport
    // account pickers never disagree with `transportAuthForRemote`.
    credentialHost: info.credentialHost,
    displayHost,
    webRoot,
    isForgeOverridden: overrideProvider !== null,
  };
}

/** Split an authority (`host` or `host:port`, including `[ipv6]:port`) into
 * normalized hostname and optional explicit port. */
export function splitAuthority(raw: string): { hostname: string; port: string | null } {
  const trimmed = raw.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    if (close > 0) {
      const host = trimmed.slice(1, close);
      const rest = trimmed.slice(close + 1);
      const port = rest.startsWith(":") && /^\d+$/.test(rest.slice(1)) ? rest.slice(1) : null;
      return { hostname: host, port };
    }
  }
  const idx = trimmed.lastIndexOf(":");
  if (idx > 0 && trimmed.indexOf(":") === idx) {
    const maybePort = trimmed.slice(idx + 1);
    if (/^\d+$/.test(maybePort)) {
      return { hostname: trimmed.slice(0, idx), port: maybePort };
    }
  }
  return { hostname: trimmed, port: null };
}

/** Compare two API authorities (mirrors Rust `authorities_match`): hostnames
 * must match; explicit ports are compared only when both sides specify one. */
export function authoritiesMatch(a: string, b: string): boolean {
  const left = splitAuthority(a);
  const right = splitAuthority(b);
  if (!left.hostname || left.hostname !== right.hostname) return false;
  if (left.port && right.port) return left.port === right.port;
  return true;
}
