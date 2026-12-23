// Remote-URL parsing, provider detection, and add/edit validation for the
// Repository settings → Remotes panel. Pure functions (no React, no IPC) so the
// list chips, the summary card, and the add/edit forms all classify URLs the
// same way — ported from the Repo Settings design's `detect`/`cap`/`validity`.

import type { ForgeAuthProvider, TokenProvider } from "./api/providers";
import { CURSOR_ORIGIN_HOST, ForgeKind } from "./api/git/types/repo";
import type { GitTransportProvider } from "./api/git";
import { FORGE_NAMES, supportsPullRequests } from "./forgeHelp";
import { i18n } from "./i18n/instance";
import { isRedactedRemoteUrl } from "./remoteUrlRedaction";

export type RemoteProvider =
  | "github"
  | "gitlab"
  | "bitbucket"
  | "azure"
  | "gitea"
  | "forgejo"
  | typeof ForgeKind.CursorOrigin
  | "other";

export interface RemoteUrlInfo {
  /** No URL entered yet. */
  empty: boolean;
  /** Parses as a host + owner/repo path. */
  valid: boolean;
  host: string | null;
  /** Exact credential authority (`host[:port]`) Git passes to helpers. */
  credentialHost: string | null;
  /** Exact decoded HTTPS path Git passes to credential helpers when
   * `credential.useHttpPath=true`. Unlike `path`, this retains a trailing
   * `.git` suffix and is never a display/repository-name normalization. */
  credentialPath: string | null;
  path: string | null;
  /** The https URL's userinfo (`https://USER@host/…`) — git's native carrier
   * for "which account authenticates this remote" (gitcredentials(7): the
   * username is part of the credential context helpers resolve against).
   * `null` for SSH/scp URLs: their `git@` is the protocol user, and account
   * selection happens via SSH keys instead. */
  user: string | null;
  /** SSH-style URL (`ssh://` or scp `git@host:`): auth = SSH key. */
  ssh: boolean;
  provider: RemoteProvider;
}

/** Whether a hostname carries `name` as a whole DNS label. Mirrors
 * `has_host_label` in `src-tauri/src/git/forge.rs` — self-hosted forges are named
 * after their software (`gitlab.example.com`, `gitlab-ee.corp.test`), so this
 * cannot anchor to the vendor domain, but a bare substring would classify
 * `notgitlab.com` as GitLab. */
const hasHostLabel = (host: string, name: string): boolean =>
  host.split(".").some((label) => label === name || label.startsWith(`${name}-`));

export const providerForHost = (host: string): RemoteProvider => {
  // Mirrors the backend `forge::classify_host` (same order, same rules) so the
  // frontend and Rust agree on which forge a remote belongs to. GitHub detection
  // is exact (github.com / *.github.com) — a host that merely contains "github"
  // (e.g. github.corp.example GHE) isn't github.com, so it must not claim PR
  // support the toolbar would deny. Forgejo is checked before Gitea because
  // Codeberg (a Forgejo instance) has a bespoke host.
  //
  // KEEP IN SYNC: any change to `classify_host` must land here too. A drift is
  // invisible at compile time and shows up as the UI naming one forge while the
  // backend dispatches another.
  if (host === "github.com" || host.endsWith(".github.com")) return "github";
  if (host === "gitlab.com" || hasHostLabel(host, "gitlab")) return "gitlab";
  if (host === "bitbucket.org" || hasHostLabel(host, "bitbucket")) return "bitbucket";
  if (host === "dev.azure.com" || host === "ssh.dev.azure.com" || host.endsWith(".visualstudio.com"))
    return "azure";
  if (host === "codeberg.org" || hasHostLabel(host, "forgejo")) return "forgejo";
  if (hasHostLabel(host, "gitea")) return "gitea";
  if (host === CURSOR_ORIGIN_HOST) return ForgeKind.CursorOrigin;
  return "other";
};

/** Map a remote's classified provider to its `ForgeKind` (Azure's `"azure"`
 * classification is the `"azure-devops"` forge), or `null` for `other`. */
export const forgeKindForRemoteProvider = (p: RemoteProvider): ForgeKind | null =>
  p === "azure" ? ForgeKind.AzureDevOps : p === "other" ? null : p;

/** Map a remote's classified provider to the `ForgeAuthProvider` used by the
 * accounts/keychain surfaces, or `null` for providers that own auth another way
 * (GitHub via `gh`) or that can't be classified (`other`). Azure normalizes the
 * `"azure"` classification to the `"azure-devops"` provider key. */
export const forgeAuthProviderFor = (p: RemoteProvider): ForgeAuthProvider | null => {
  switch (p) {
    case "gitlab":
      return "gitlab";
    case "bitbucket":
      return "bitbucket";
    case "azure":
      return "azure-devops";
    case "gitea":
      return "gitea";
    case "forgejo":
      return "forgejo";
    case ForgeKind.CursorOrigin:
      return ForgeKind.CursorOrigin;
    default:
      return null;
  }
};

/** The Settings → Accounts connect view for a remote's provider: GitHub, or a
 * forge with its own auth key; `null` when GitLane can't connect that host. */
export const connectIntentFor = (p: RemoteProvider): "github" | ForgeAuthProvider | null =>
  p === "github" ? "github" : forgeAuthProviderFor(p);

/** Map a classified remote provider to the provider tag used by git transport
 * auth refs. Cursor Origin is CLI-session only — git uses the system helper /
 * SSH — so it maps to `"other"`, never a GitLane-owned token injector. */
export const transportProviderForRemoteProvider = (p: RemoteProvider): GitTransportProvider => {
  switch (p) {
    case "azure":
      return "azure-devops";
    case ForgeKind.CursorOrigin:
    case "other":
      return "other";
    default:
      return p;
  }
};

/** Same mapping for a forge-auth probe key. Origin is in `ForgeAuthProvider`
 * (CLI whoami) but is not a git-transport provider. */
export const transportProviderForForgeAuth = (p: TokenProvider): GitTransportProvider =>
  p === ForgeKind.CursorOrigin ? "other" : p;

/** The exact credential-context path git sends to helpers for `info`, or `null`
 * for host-only scope. Azure requires the full URL path when
 * `credential.useHttpPath=true`; every other provider remains host-scoped. */
export const credentialScopePath = (info: RemoteUrlInfo): string | null =>
  info.provider === "azure" ? info.credentialPath : null;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

/** Decode a URL path the way Git's credential parser does: valid `%HH` bytes
 * are decoded once and malformed escapes remain literal. Git preserves `%00`
 * rather than placing a NUL in its line protocol, so keep that escape intact;
 * the separator validation below rejects decoded CR/LF before IPC. */
const decodeGitCredentialPath = (value: string): string => {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; ) {
    const escape = value.slice(index, index + 3);
    if (/^%[0-9a-f]{2}$/i.test(escape) && escape.toLowerCase() !== "%00") {
      bytes.push(Number.parseInt(escape.slice(1), 16));
      index += 3;
      continue;
    }
    const codePoint = value.codePointAt(index);
    if (codePoint === undefined) break;
    const character = String.fromCodePoint(codePoint);
    bytes.push(...utf8Encoder.encode(character));
    index += character.length;
  }
  // Git removes trailing path separators after URL decoding but preserves an
  // encoded leading slash (for example `%2Forg` becomes `/org`).
  return utf8Decoder.decode(Uint8Array.from(bytes)).replace(/\/+$/, "");
};

const hasCredentialProtocolSeparator = (value: string | null): boolean =>
  value !== null && /[\r\n\0]/.test(value);

/** Provider token prefixes that mark a URL's username slot as holding a
 * credential rather than an account selector. Mirrors
 * `TOKEN_USERNAME_PREFIXES` in `src-tauri/src/redact.rs`, where each entry also
 * hides bare tokens in diagnostics, so an entry must be distinctive. */
const TOKEN_USERNAME_PREFIXES = [
  "ghp_",
  "gho_",
  "ghu_",
  "ghs_",
  "ghr_",
  "github_pat_",
  "glpat-",
  "glptt-",
  "gldt-",
  "glrt-",
  "glsoat-",
  "glimt-",
  "glagent-",
  "glcbt-",
  "ATBB",
  "ATCTT",
  "ATATT",
];

/** Whether a URL's username slot actually holds a credential. Conservative by
 * design — usernames are how per-remote auth selects an account, and the OAuth
 * sentinels (`oauth2`, `x-token-auth`) are not secrets. Mirrors
 * `is_secretlike_username` in `src-tauri/src/redact.rs`. */
export const isSecretlikeUsername = (raw: string): boolean => {
  // Classify the *decoded* userinfo — git percent-decodes it, so `ghp%5FAbCd…`
  // authenticates as `ghp_AbCd…` while matching no literal prefix and failing
  // the token-alphabet test below. Malformed escapes decode to themselves.
  let user = raw;
  try {
    user = decodeURIComponent(raw);
  } catch {
    user = raw;
  }
  return (
    TOKEN_USERNAME_PREFIXES.some((prefix) => user.startsWith(prefix)) ||
    (user.length >= 32 &&
      /^[A-Za-z0-9_-]+$/.test(user) &&
      /\d/.test(user) &&
      /[A-Z]/.test(user) &&
      /[a-z]/.test(user))
  );
};

/** Whether a URL's userinfo carries a credential — an explicit `user:password`
 * half, or a token parked in the username slot (`https://<token>@host/…`, which
 * GitHub and GitLab both accept). The final `@` terminates userinfo so
 * malformed inputs with an unescaped `@` in the password are still rejected.
 * Username-only account selectors remain valid.
 *
 * Applies to `ssh://` and `git://` as well as HTTP(S): git will persist any of
 * them verbatim into `.git/config`, so a password is just as exposed there. */
export const httpUrlHasPassword = (raw: string): boolean => {
  const url = (raw ?? "").trim();
  const schemeEnd = url.indexOf("://");
  if (schemeEnd < 0) return false;
  const scheme = url.slice(0, schemeEnd).toLowerCase();
  if (!["http", "https", "ssh", "git"].includes(scheme)) return false;
  const rest = url.slice(schemeEnd + 3);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = rest.slice(0, authorityEnd < 0 ? rest.length : authorityEnd);
  const at = authority.lastIndexOf("@");
  if (at < 0) return false;
  const userinfo = authority.slice(0, at);
  return userinfo.includes(":") || isSecretlikeUsername(userinfo);
};

/** Parse an https or SSH/scp git remote URL into host + path + provider. */
export const detectRemoteUrl = (raw: string): RemoteUrlInfo => {
  const url = (raw ?? "").trim();
  const miss: RemoteUrlInfo = {
    empty: !url,
    valid: false,
    host: null,
    credentialHost: null,
    credentialPath: null,
    path: null,
    user: null,
    ssh: false,
    provider: "other",
  };
  if (!url) return miss;
  if (hasCredentialProtocolSeparator(url)) return miss;
  if (httpUrlHasPassword(url)) return miss;

  let host: string | null = null;
  let credentialHost: string | null = null;
  let credentialPath: string | null = null;
  let path: string | null = null;
  let ssh = false;
  let m: RegExpMatchArray | null;
  if ((m = url.match(/^https?:\/\/([^/\s]+)\/(.+)$/i))) {
    const [, httpsHost, rawPath] = m;
    host = httpsHost;
    // Git removes literal leading separators before decoding, then strips all
    // trailing separators after decoding. Keep the repo/display path's historic
    // `.git` normalization separate from this transport credential value.
    const pathWithoutOuterSlashes = rawPath.replace(/^\/+|\/+$/g, "");
    credentialPath = decodeGitCredentialPath(rawPath.replace(/^\/+/, ""));
    path = pathWithoutOuterSlashes.replace(/\.git$/i, "");
  } else if ((m = url.match(/^ssh:\/\/(?:[^@/\s]+@)?(\[[^\]\s]+\]|[^:/\s]+)(?::(\d+))?\/(.+?)(?:\.git)?\/?$/i))) {
    const [, sshHost, sshPort, sshPath] = m;
    host = sshHost;
    credentialHost = sshPort ? `${sshHost}:${sshPort}` : sshHost;
    path = sshPath;
    ssh = true;
  } else if ((m = url.match(/^git@([^:/\s]+):(.+?)(?:\.git)?\/?$/i))) {
    [, host, path] = m;
    credentialHost = host;
    ssh = true;
  }
  // Require a host and at least an owner/repo (two path segments).
  if (!host || !path || path.split("/").filter(Boolean).length < 2) return miss;
  if (
    hasCredentialProtocolSeparator(host) ||
    hasCredentialProtocolSeparator(path) ||
    hasCredentialProtocolSeparator(credentialPath)
  )
    return miss;

  // Split off username-only https userinfo (https://user@host/…) — that's the
  // account selector git hands to credential helpers. A colon before the final
  // `@` is a password delimiter; reject that form so a token/password can never
  // be persisted in remote config or echoed across IPC. Preserve the host[:port]
  // authority for credential scoping while also exposing a portless display host
  // for provider classification.
  let user: string | null = null;
  if (!ssh && host.includes("@")) {
    const at = host.lastIndexOf("@");
    const rawUser = host.slice(0, at);
    try {
      user = decodeURIComponent(rawUser) || null;
    } catch {
      return miss;
    }
    host = host.slice(at + 1);
  }
  if (hasCredentialProtocolSeparator(user) || hasCredentialProtocolSeparator(host)) return miss;
  credentialHost = (credentialHost ?? host).toLowerCase();
  if (host.startsWith("[")) {
    const close = host.indexOf("]");
    if (close < 0) return miss;
    host = host.slice(1, close);
  } else {
    host = host.split(":")[0] || host;
  }
  host = host.replace(/^www\./, "").toLowerCase();
  return {
    empty: false,
    valid: true,
    host,
    credentialHost,
    credentialPath,
    path,
    user,
    ssh,
    provider: providerForHost(host),
  };
};

/** Rewrite an https remote URL's userinfo — the git-native way to pin which
 * account authenticates the remote (`https://LOGIN@host/…`); `null` removes
 * it (back to the default credential lookup). SSH/invalid URLs are returned
 * unchanged: their account is the SSH key, not a username. */
export const withUrlUser = (raw: string, user: string | null): string => {
  const url = (raw ?? "").trim();
  const m = url.match(/^(https?:\/\/)(?:[^/@]+@)?(.+)$/i);
  if (!m) return url;
  const [, scheme, rest] = m;
  return user ? `${scheme}${encodeURIComponent(user)}@${rest}` : `${scheme}${rest}`;
};

/** A user-friendly subset of git's remote-name rules: start with a letter or
 * digit, then letters/digits/`.`/`_`/`-` (no spaces or other punctuation). Keeps
 * obviously-bad names out of the add form before the git layer rejects them. */
export const isValidRemoteName = (raw: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw.trim());

/** Forges with an in-app pull/merge-request surface (mirrors the toolbar provider
 * model): GitHub PRs, GitLab MRs (GL-140), Bitbucket Cloud PRs (GL-141), and
 * Cursor Origin PRs. */
export const providerSupportsPrs = (p: RemoteProvider): boolean =>
  supportsPullRequests(p);

/** The request noun a provider uses in copy — GitLab has "merge requests",
 * everyone else "pull requests" — so GitLab-facing text reads correctly (GL-145). */
export const prNoun = (p: RemoteProvider): string =>
  p === "gitlab" ? i18n.t("common:remotes.mergeRequests") : i18n.t("common:remotes.pullRequests");
/** The short form of {@link prNoun} ("MR" / "PR"). */
export const prAbbr = (p: RemoteProvider): string => (p === "gitlab" ? "MR" : "PR");

export const providerLabel = (p: RemoteProvider): string => {
  const kind = forgeKindForRemoteProvider(p);
  return kind ? FORGE_NAMES[kind].label : i18n.t("common:remotes.thisHost");
};

export type RemoteValidityLevel = "neutral" | "ok" | "warn" | "bad";

export interface RemoteValidity {
  level: RemoteValidityLevel;
  message: string;
  /** True when the URL is savable (valid), regardless of PR support. */
  ok: boolean;
}

/** Validate a remote URL for the add/edit forms: neutral (empty), bad (invalid),
 * ok (GitHub/GitLab/Bitbucket — PRs) or warn (valid other forge — no PRs, still
 * usable). */
export const validateRemoteUrl = (raw: string): RemoteValidity => {
  // Checked here, not in `detectRemoteUrl`: a configured remote read back with a
  // redacted credential must keep its provider and transport auth.
  if (isRedactedRemoteUrl(raw)) return { level: "bad", message: i18n.t("common:remotes.redactedUrl"), ok: false };
  const d = detectRemoteUrl(raw);
  if (d.empty) return { level: "neutral", message: i18n.t("common:remotes.enterUrl"), ok: false };
  if (!d.valid) return { level: "bad", message: i18n.t("common:remotes.invalidUrl"), ok: false };
  if (providerSupportsPrs(d.provider)) {
    return {
      level: "ok",
      message: i18n.t("common:remotes.prsEnabled", {
        provider: providerLabel(d.provider),
        host: d.host ?? "",
        noun: prNoun(d.provider),
      }),
      ok: true,
    };
  }
  return {
    level: "warn",
    message: i18n.t("common:remotes.prsUnavailable", { host: d.host ?? "", provider: providerLabel(d.provider) }),
    ok: true,
  };
};
