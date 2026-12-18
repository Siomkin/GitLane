import type { RepoGraph } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { buildSquashMessage, getSquashEligibility } from "@/store/selection";
import { otherSquashTargets, type SquashTarget } from "@/store/squashTargets";
import type { SquashRequest } from "@/store/ui";
import type { MenuItem } from "@/components/chrome/overlays/shared";

interface SquashMenuOptions {
  graph: RepoGraph | null;
  shas: string[];
  branch: string | null;
  repoPath: string;
  openSquash: (request: SquashRequest) => void;
}

export function squashMenuItems(options: SquashMenuOptions): MenuItem[] {
  const { graph, shas, branch, repoPath, openSquash } = options;
  const squash = getSquashEligibility(graph, shas);
  const currentEligible = squash.ok && (squash.atTip || branch !== null);
  const targets: (SquashTarget | undefined)[] = currentEligible
    ? [undefined]
    : otherSquashTargets(graph, shas, branch, repoPath);
  return targets.map((target) => ({
    label: target
      ? i18n.t("navigation:menus.squash.labelOnBranch", { count: shas.length, branch: target.branch })
      : i18n.t("navigation:menus.squash.label", { count: shas.length }),
    onClick: () =>
      openSquash({
        shas,
        defaultMessage: buildSquashMessage(graph, shas),
        atTip: Boolean(squash.atTip),
        ...(target ? { target } : {}),
      }),
  }));
}
