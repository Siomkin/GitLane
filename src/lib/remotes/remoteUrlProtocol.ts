// Pure HTTPS <-> SSH rewriting for the remote URL editors. Works on the raw text
// so the host casing, path and `.git` suffix survive exactly as typed.

import { remoteProviderFromOverride } from "./remoteForge";
import { detectRemoteUrl } from "./remotes";
import { isRedactedRemoteUrl } from "./remoteUrlRedaction";

export const RemoteProtocol = { Https: "https", Ssh: "ssh" } as const;
export type RemoteProtocol = (typeof RemoteProtocol)[keyof typeof RemoteProtocol];

export interface RemoteProtocolOptions {
  /** Web root of the URL being edited (`effectiveRemoteInfo` of the draft), never
   * of the saved remote. Used only when its host matches the URL's. */
  webRoot?: string | null;
  forgeOverride?: string | null;
}

export interface ConvertedRemoteUrl {
  url: string;
  /** The HTTP port carried into `ssh://`, if any; the server's SSH port may differ. */
  carriedPort: string | null;
}

interface UrlParts {
  protocol: RemoteProtocol;
  /** As typed; an IPv6 host keeps its brackets. */
  host: string;
  /** Explicit port, or null when absent or the HTTP(S) scheme's default. */
  port: string | null;
  /** Without leading slashes. */
  path: string;
}

const URL_FORM = /^(https?|ssh):\/\/(?:[^/]*@)?(\[[^\]\s]+\]|[^:/\s]+)(?::(\d+))?\/+(.+)$/i;
const SCP_FORM = /^git@([^:/\s]+):\/*(.+)$/i;
/** Hosts a forge offers for SSH over port 443; they serve no HTTPS remotes. */
const HTTPS_HOST: Record<string, string> = {
  "ssh.github.com": "github.com",
  "altssh.gitlab.com": "gitlab.com",
  "altssh.bitbucket.org": "bitbucket.org",
};
const DEFAULT_PORT: Record<string, string> = { http: "80", https: "443" };

const splitUrl = (url: string): UrlParts | null => {
  const scp = url.match(SCP_FORM);
  if (scp) return { protocol: RemoteProtocol.Ssh, host: scp[1], port: null, path: scp[2] };
  const match = url.match(URL_FORM);
  if (!match) return null;
  const [, rawScheme, host, port, path] = match;
  const scheme = rawScheme.toLowerCase();
  return {
    protocol: scheme === "ssh" ? RemoteProtocol.Ssh : RemoteProtocol.Https,
    host,
    port: port && port !== DEFAULT_PORT[scheme] ? port : null,
    path,
  };
};

/** Parts of a URL that can be converted, or null when it cannot: empty, invalid,
 * redacted, `git://`, carrying a query or fragment, or on a forge whose HTTPS and
 * SSH paths have different shapes: Azure DevOps (`/_git/`) and self-hosted
 * Bitbucket (`/scm/`, and its own SSH port). */
const convertibleParts = (url: string, forgeOverride?: string | null): UrlParts | null => {
  if (/[?#]/.test(url) || isRedactedRemoteUrl(url)) return null;
  const info = detectRemoteUrl(url);
  const provider = remoteProviderFromOverride(forgeOverride) ?? info.provider;
  if (!info.valid || info.provider === "azure" || provider === "azure") return null;
  if (info.path?.split("/").includes("_git")) return null;
  if (provider === "bitbucket" && !/(^|\.)bitbucket\.org$/.test(info.host ?? "")) return null;
  return splitUrl(url);
};

/** The web root's origin and `/subpath`, when it belongs to `host`. */
const matchingWebRoot = (webRoot: string | null | undefined, host: string) => {
  if (!webRoot) return null;
  try {
    const { origin, hostname, pathname } = new URL(webRoot);
    if (hostname.toLowerCase() !== host.toLowerCase()) return null;
    return { origin, subpath: pathname.replace(/^\/+|\/+$/g, "") };
  } catch {
    return null;
  }
};

const stripSubpath = (path: string, subpath: string | undefined): string => {
  if (!subpath || !path.startsWith(`${subpath}/`)) return path;
  const rest = path.slice(subpath.length + 1);
  // Never strip into `owner/repo` itself.
  return rest.split("/").filter(Boolean).length >= 2 ? rest : path;
};

/** The transport `raw` uses, or null when it cannot be switched. */
export const detectRemoteProtocol = (
  raw: string,
  { forgeOverride }: Pick<RemoteProtocolOptions, "forgeOverride"> = {},
): RemoteProtocol | null => convertibleParts(raw.trim(), forgeOverride)?.protocol ?? null;

/** Rewrite `raw` for `target`, or null when it cannot be converted. */
export const convertRemoteUrlProtocol = (
  raw: string,
  target: RemoteProtocol,
  { webRoot, forgeOverride }: RemoteProtocolOptions = {},
): ConvertedRemoteUrl | null => {
  const url = raw.trim();
  const parts = convertibleParts(url, forgeOverride);
  if (!parts) return null;
  const { protocol, host, port, path } = parts;
  if (protocol === target) return { url, carriedPort: null };

  const webHost = HTTPS_HOST[host.toLowerCase()] ?? host;
  const web = matchingWebRoot(webRoot, target === RemoteProtocol.Https ? webHost : host);
  const repoPath = stripSubpath(path, web?.subpath);
  if (target === RemoteProtocol.Https) {
    const base = web ? [web.origin, web.subpath].filter(Boolean).join("/") : `https://${webHost}`;
    return { url: `${base}/${repoPath}`, carriedPort: null };
  }
  // scp form (`git@host:path`) can hold neither a port nor an IPv6 host.
  if (port || host.startsWith("[")) {
    return {
      url: `ssh://git@${host}${port ? `:${port}` : ""}/${repoPath}`,
      carriedPort: port,
    };
  }
  return { url: `git@${host}:${repoPath}`, carriedPort: null };
};
