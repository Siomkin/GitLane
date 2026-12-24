import { CURSOR_ORIGIN_HOST, ForgeKind } from "@/lib/api";
import type { RepoForge } from "@/lib/api";
import { FORGE_NAMES } from "@/lib/remotes/forgeHelp";
import { i18n } from "@/lib/i18n";
import { authorityFromHttpUrl } from "@/lib/remotes/remoteForge";
import type { ProviderState } from "./state";
import type { ProviderPopoverModel } from "./popoverTypes";

export type {
  PopoverAction,
  PopoverCapability,
  PopoverIconKey,
  PopoverLinkSpec,
  PopoverPrimary,
  ProviderPopoverModel,
  ProviderSettingsSection,
} from "./popoverTypes";
import { webUrlSlug } from "@/lib/paths";

const MUTED = "text-neutral-500 dark:text-neutral-400";
const STRONG = "text-neutral-700 dark:text-neutral-200";
const ROSE = "text-rose-600 dark:text-rose-400";
const TRANSPORT_TONE = "text-blue-600 dark:text-blue-400 bg-blue-500/12";

/** `owner/repo` from a web URL (scheme + host + trailing `.git` stripped),
 * falling back to the host when no path is available. */
const slugOf = (webUrl: string | null, host: string | null): string => {
  const fallback = i18n.t("chrome:provider.remoteFallback");
  return webUrl ? webUrlSlug(webUrl) || host || fallback : (host ?? fallback);
};

type PrForge =
  | typeof ForgeKind.GitHub
  | typeof ForgeKind.GitLab
  | typeof ForgeKind.Bitbucket
  | typeof ForgeKind.Gitea
  | typeof ForgeKind.Forgejo
  | typeof ForgeKind.CursorOrigin;
type PrVariant = "connected" | "transport-auth" | "needs-auth";
type Links = Pick<ProviderPopoverModel, "hostEyebrow" | "hostLinks" | "settings">;
type PrForgeI18nKey = "github" | "gitlab" | "bitbucket" | "gitea" | "forgejo" | "cursorOrigin";

const NO_LINKS: Links = { hostEyebrow: null, hostLinks: [], settings: null };

interface PrForgeSpec {
  defaultHost: string;
  i18nKey: PrForgeI18nKey;
  isMergeRequest: boolean;
  /** The links group for a repo web URL (the caller handles a missing URL). */
  links: (webUrl: string, host: string, prCount: number) => Links;
  /** GitHub offers "sign in" here; the other forges link out to the repo. */
  transportSignIn: boolean;
}

const PR_FORGE_SPEC: Record<PrForge, PrForgeSpec> = {
  [ForgeKind.GitHub]: {
    defaultHost: "github.com",
    i18nKey: "github",
    isMergeRequest: false,
    links: (gh, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [
        { icon: "pr", label: i18n.t("chrome:provider.popover.pullRequestsCount", { count: prCount }), href: `${gh}/pulls` },
        { icon: "issue", label: i18n.t("chrome:provider.popover.issues"), href: `${gh}/issues` },
      ],
      settings: {
        eyebrow: i18n.t("chrome:provider.popover.settingsOnHost", { host }),
        mono: "/settings",
        links: [
          { icon: "gear", label: i18n.t("chrome:provider.popover.general"), href: `${gh}/settings` },
          { icon: "branch", label: i18n.t("chrome:provider.popover.branches"), href: `${gh}/settings/branches` },
          { icon: "people", label: i18n.t("chrome:provider.popover.collaboratorsTeams"), href: `${gh}/settings/access` },
          { icon: "webhook", label: i18n.t("chrome:provider.popover.webhooks"), href: `${gh}/settings/hooks` },
        ],
      },
    }),
    transportSignIn: true,
  },
  // GitLab's links live under `/-/`; no settings sub-group (GL-145).
  [ForgeKind.GitLab]: {
    defaultHost: "gitlab.com",
    i18nKey: "gitlab",
    isMergeRequest: true,
    links: (webUrl, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [
        { icon: "pr", label: i18n.t("chrome:provider.popover.mergeRequestsCount", { count: prCount }), href: `${webUrl}/-/merge_requests` },
        { icon: "issue", label: i18n.t("chrome:provider.popover.issues"), href: `${webUrl}/-/issues` },
      ],
      settings: null,
    }),
    transportSignIn: false,
  },
  // Bitbucket: `/pull-requests` and `/issues`; no settings sub-group (GL-141).
  [ForgeKind.Bitbucket]: {
    defaultHost: "bitbucket.org",
    i18nKey: "bitbucket",
    isMergeRequest: false,
    links: (webUrl, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [
        { icon: "pr", label: i18n.t("chrome:provider.popover.pullRequestsCount", { count: prCount }), href: `${webUrl}/pull-requests` },
        { icon: "issue", label: i18n.t("chrome:provider.popover.issues"), href: `${webUrl}/issues` },
      ],
      settings: null,
    }),
    transportSignIn: false,
  },
  // Gitea & Forgejo: `/pulls`, `/issues`, `/settings` built from port-preserving webUrl.
  [ForgeKind.Gitea]: {
    defaultHost: "gitea.com",
    i18nKey: "gitea",
    isMergeRequest: false,
    links: (webUrl, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [
        { icon: "pr", label: i18n.t("chrome:provider.popover.pullRequestsCount", { count: prCount }), href: `${webUrl}/pulls` },
        { icon: "issue", label: i18n.t("chrome:provider.popover.issues"), href: `${webUrl}/issues` },
      ],
      settings: {
        eyebrow: i18n.t("chrome:provider.popover.settingsOnHost", { host }),
        mono: "/settings",
        links: [{ icon: "gear", label: i18n.t("chrome:provider.popover.general"), href: `${webUrl}/settings` }],
      },
    }),
    transportSignIn: true,
  },
  [ForgeKind.Forgejo]: {
    defaultHost: "codeberg.org",
    i18nKey: "forgejo",
    isMergeRequest: false,
    links: (webUrl, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [
        { icon: "pr", label: i18n.t("chrome:provider.popover.pullRequestsCount", { count: prCount }), href: `${webUrl}/pulls` },
        { icon: "issue", label: i18n.t("chrome:provider.popover.issues"), href: `${webUrl}/issues` },
      ],
      settings: {
        eyebrow: i18n.t("chrome:provider.popover.settingsOnHost", { host }),
        mono: "/settings",
        links: [{ icon: "gear", label: i18n.t("chrome:provider.popover.general"), href: `${webUrl}/settings` }],
      },
    }),
    transportSignIn: true,
  },
  // Cursor Origin uses the Cursor brand mark; never falls through to GitHub
  // copy or the "No PRs" forge model.
  [ForgeKind.CursorOrigin]: {
    defaultHost: CURSOR_ORIGIN_HOST,
    i18nKey: "cursorOrigin",
    isMergeRequest: false,
    links: (webUrl, host, prCount) => ({
      hostEyebrow: i18n.t("chrome:provider.popover.onHost", { host }),
      hostLinks: [{ icon: "pr", label: i18n.t("chrome:provider.popover.pullRequestsCount", { count: prCount }), href: webUrl }],
      settings: null,
    }),
    transportSignIn: false,
  },
};

const isPrForgeKind = (kind: ForgeKind | null): kind is PrForge => kind != null && kind in PR_FORGE_SPEC;

const displayAuthority = (forge: RepoForge, fallback: string): string => {
  const webAuth = authorityFromHttpUrl(forge.webUrl);
  if (forge.host) {
    if (webAuth && !forge.host.includes(":") && webAuth.startsWith(`${forge.host.toLowerCase()}:`)) {
      return webAuth;
    }
    return forge.host;
  }
  return webAuth ?? fallback;
};

/** A recognised PR-capable remote — signed in (`connected`), git auth only
 * (`transport-auth`), or not signed in (`needs-auth`). `kind` picks the spec;
 * a null kind is the GitHub default. */
const prForgeModel = (
  forge: RepoForge,
  kind: PrForge,
  prCount: number,
  variant: PrVariant,
): ProviderPopoverModel => {
  const spec = PR_FORGE_SPEC[kind];
  const { label } = FORGE_NAMES[kind];
  const host = displayAuthority(forge, spec.defaultHost);
  const base = {
    headerForge: kind,
    headerIcon: "cloud" as const,
    headerTone: STRONG,
    title: slugOf(forge.webUrl, host),
    host,
    headHref: forge.webUrl,
    ...(forge.webUrl ? spec.links(forge.webUrl, host, prCount) : NO_LINKS),
  };
  if (variant === "connected") {
    const viewLabel = spec.isMergeRequest
      ? prCount > 0
        ? i18n.t("chrome:provider.popover.viewMergeRequestsCount", { count: prCount })
        : i18n.t("chrome:provider.popover.viewMergeRequests")
      : prCount > 0
        ? i18n.t("chrome:provider.popover.viewPullRequestsCount", { count: prCount })
        : i18n.t("chrome:provider.popover.viewPullRequests");
    return {
      ...base,
      capability: {
        label: i18n.t(spec.isMergeRequest ? "chrome:provider.popover.mrsOn" : "chrome:provider.popover.prsOn"),
        tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/12",
      },
      note: "",
      primary: {
        icon: "pr",
        label: viewLabel,
        suffix: "→",
        action: { kind: "view-prs" },
      },
    };
  }
  if (variant === "transport-auth") {
    return {
      ...base,
      capability: { label: i18n.t("chrome:provider.popover.gitAuth"), tone: TRANSPORT_TONE },
      note: i18n.t(`chrome:provider.popover.${spec.i18nKey}.transportNote`),
      primary: spec.transportSignIn
        ? {
            icon: "key",
            label: i18n.t(
              spec.isMergeRequest
                ? "chrome:provider.popover.signInForMergeRequests"
                : "chrome:provider.popover.signInForPullRequests",
            ),
            suffix: "",
            action: { kind: "sign-in" },
          }
        : forge.webUrl
          ? {
              icon: "external",
              label: i18n.t("chrome:provider.popover.openOn", { label }),
              suffix: "↗",
              action: { kind: "open-url", url: forge.webUrl },
            }
          : null,
      ...NO_LINKS,
    };
  }
  return {
    ...base,
    capability: {
      label: i18n.t(`chrome:provider.popover.${spec.i18nKey}.needsAuthChip`),
      tone: "text-amber-600 dark:text-amber-400 bg-amber-500/12",
    },
    note: i18n.t(`chrome:provider.popover.${spec.i18nKey}.needsAuthNote`),
    primary: {
      icon: "key",
      label: i18n.t(`chrome:provider.popover.${spec.i18nKey}.needsAuthPrimary`),
      suffix: "",
      action: { kind: "sign-in" },
    },
  };
};

/** A non-PR forge: recognised (Azure/Gitea/Forgejo) or an unrecognised host. The
 * repo link still works; pull requests do not. */
const forgeModel = (forge: RepoForge): ProviderPopoverModel => {
  const host = displayAuthority(forge, i18n.t("chrome:provider.remoteFallback"));
  const label = forge.forge ?? displayAuthority(forge, i18n.t("chrome:provider.thisRemoteFallback"));
  return {
    headerForge: forge.kind,
    headerIcon: "cloud",
    headerTone: MUTED,
    title: slugOf(forge.webUrl, forge.host),
    host,
    headHref: forge.webUrl,
    capability: {
      label: i18n.t("chrome:provider.popover.noPrs"),
      tone: "text-neutral-500 dark:text-neutral-400 bg-black/[0.05] dark:bg-white/[0.07]",
    },
    note: i18n.t("chrome:provider.popover.unsupportedNote", { label }),
    primary: forge.webUrl
      ? {
          icon: "external",
          label: i18n.t("chrome:provider.popover.openOn", { label }),
          suffix: "↗",
          action: { kind: "open-url", url: forge.webUrl },
        }
      : null,
    hostEyebrow: null,
    hostLinks: [],
    settings: null,
  };
};

const missingModel = (): ProviderPopoverModel => ({
  headerForge: null,
  headerIcon: "cloudOff",
  headerTone: MUTED,
  title: i18n.t("chrome:provider.popover.missingTitle"),
  host: i18n.t("chrome:provider.popover.missingHost"),
  headHref: null,
  capability: null,
  note: i18n.t("chrome:provider.popover.missingNote"),
  primary: { icon: "plus", label: i18n.t("chrome:provider.popover.addRemote"), suffix: "", action: { kind: "add-remote" } },
  hostEyebrow: null,
  hostLinks: [],
  settings: null,
});

const errorModel = (detail?: string | null): ProviderPopoverModel => {
  const reason = detail?.trim().replace(/^Error:\s*/i, "");
  return {
    headerForge: null,
    headerIcon: "warning",
    headerTone: ROSE,
    title: i18n.t("chrome:provider.popover.errorTitle"),
    host: reason || i18n.t("chrome:provider.popover.errorHostFallback"),
    headHref: null,
    capability: { label: i18n.t("chrome:provider.popover.error"), tone: "text-rose-600 dark:text-rose-400 bg-rose-500/12" },
    note: i18n.t("chrome:provider.popover.errorNote"),
    primary: {
      icon: "external",
      label: i18n.t("chrome:provider.popover.setupGh"),
      suffix: "↗",
      action: { kind: "open-url", url: "https://cli.github.com" },
    },
    hostEyebrow: null,
    hostLinks: [],
    settings: null,
  };
};

/** Build the popover content for a provider status. GitHub and GitLab forges
 * show a PR/MR + links surface (each with its own connected / needs-auth copy);
 * other recognised forges and unrecognised hosts share the "no PRs, open
 * externally" shape; missing/error are static panels. */
export const providerPopoverModel = (
  state: ProviderState,
  forge: RepoForge,
  prCount: number,
  /** The accounts-store error string for the `error` state; surfaced verbatim
   * (trimmed) so users can tell "install" from "upgrade/refresh". */
  errorDetail?: string | null,
): ProviderPopoverModel => {
  switch (state) {
    case "missing":
      return missingModel();
    case "error":
      return errorModel(errorDetail);
    case "needs-auth":
    case "transport-auth":
      // Any other kind here is the gh default (github.com is gh's host).
      return prForgeModel(forge, isPrForgeKind(forge.kind) ? forge.kind : ForgeKind.GitHub, prCount, state);
    case "connected":
      return isPrForgeKind(forge.kind) ? prForgeModel(forge, forge.kind, prCount, state) : forgeModel(forge);
    case "unsupported":
      return forgeModel(forge);
  }
};
