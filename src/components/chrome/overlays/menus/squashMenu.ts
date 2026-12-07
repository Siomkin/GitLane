import type { RepoGraph } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { buildSquashMessage, getSquashEligibility } from "@/store/selection";
import { otherSquashTargets, type SquashTarget } from "@/store/squashTargets";
import type { PromptRequest } from "@/store/ui";
import type { MenuItem } from "@/components/chrome/overlays/shared";

interface SquashMenuOptions {
  graph: RepoGraph | null;
  shas: string[];
  branch: string | null;
  repoPath: string;
  requestPrompt: (request: PromptRequest) => void;
  submit: (message: string, target?: SquashTarget) => void;
}

export function squashMenuItems(options: SquashMenuOptions): MenuItem[] {
  const { graph, shas, branch, repoPath, requestPrompt, submit } = options;
  const squash = getSquashEligibility(graph, shas);
  const currentEligible = squash.ok && (squash.atTip || branch !== null);
  const targets: (SquashTarget | undefined)[] = currentEligible
    ? [undefined]
    : otherSquashTargets(graph, shas, branch, repoPath);
  return targets.map((target) => ({
    label: target
      ? i18n.t("navigation:menus.squash.labelOnBranch", { count: shas.length, branch: target.branch })
      : i18n.t("navigation:menus.squash.label", { count: shas.length }),
    onClick: () => requestPrompt({
      title: target
        ? i18n.t("navigation:menus.squash.titleOnBranch", { count: shas.length, branch: target.branch })
        : i18n.t("navigation:menus.squash.title", { count: shas.length }),
      message: target
        ? i18n.t("navigation:menus.squash.messageOnBranch", { branch: target.branch })
        : squash.atTip
          ? i18n.t("navigation:menus.squash.messageAtTip")
          : i18n.t("navigation:menus.squash.messageRewrite"),
      placeholder: i18n.t("navigation:menus.squash.placeholder"),
      defaultValue: buildSquashMessage(graph, shas),
      multiline: true,
      confirmLabel: i18n.t("navigation:menus.squash.confirmLabel"),
      onSubmit: (message) => submit(message, target),
    }),
  }));
}
