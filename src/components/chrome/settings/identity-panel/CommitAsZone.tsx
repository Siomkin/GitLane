// The repo's commit identity selector: pick the git profile written to this
// repo's local git config. The profile list is the picker; a separate
// unmanaged callout appears only when the current repo config does not match a
// saved profile or this computer's global git identity.

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useAccounts } from "@/store/accounts";
import { appliedCommitSource, useIdentities } from "@/store/identities";
import { selectCommitSource } from "@/lib/identities";
import { profileInitials, signingLabel } from "@/lib/profiles";
import { useUi } from "@/store/ui";
import { ArrowUpRightIcon, GitBranchIcon, PlusIcon, UserIcon } from "@/components/ui/icons";
import { useEscapeOwner } from "@/components/chrome/overlays/dialogs/frame";
import { Badge, HintBadges, ProfileChoiceRow } from "./identityChoices";

export function CommitAsZone() {
  const { t } = useTranslation(["settings", "common"]);
  const [picking, setPicking] = useState(false);
  const summary = useRepo((s) => s.summary);
  const repoIdentity = useAccounts((s) => s.repoIdentity);
  const manuals = useIdentities((s) => s.manualIdentities);
  const defaultIdentity = useIdentities((s) => s.defaultIdentity);
  const applyCommitSource = useIdentities((s) => s.applyCommitSource);
  const closeRepoSettings = useUi((s) => s.closeRepoSettings);
  const openIdentitiesSettings = useUi((s) => s.openIdentitiesSettings);
  // While the list is open it owns Escape, so one press collapses only the list.
  useEscapeOwner(() => setPicking(false), picking);

  if (!summary) return null;

  const selection = selectCommitSource(repoIdentity, manuals, appliedCommitSource(), defaultIdentity);
  // What the repo currently commits as: the local pin, else the global config.
  const effectiveName = repoIdentity?.name ?? defaultIdentity?.name ?? "";
  const effectiveEmail = repoIdentity?.email ?? defaultIdentity?.email ?? "";
  const selectedManual =
    selection.kind === "manual" ? manuals.find((p) => p.id === selection.id) ?? null : null;

  const adoptAsIdentity = () => {
    if (!repoIdentity) return;
    closeRepoSettings();
    openIdentitiesSettings({
      kind: "new",
      prefill: {
        name: repoIdentity.name,
        email: repoIdentity.email,
        signingKey: repoIdentity.signingKey,
        gpgFormat:
          repoIdentity.gpgFormat === "ssh"
            ? "ssh"
            : repoIdentity.gpgFormat === "openpgp"
              ? "openpgp"
              : undefined,
        gpgSign: repoIdentity.gpgSign,
        tagGpgSign: repoIdentity.tagGpgSign,
      },
    });
  };

  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-[11px] font-semibold tracking-[0.08em] text-neutral-500 dark:text-neutral-400">
          {t("settings:repoIdentity.section")}
        </div>
        <button type="button"
          onClick={() => {
            closeRepoSettings();
            openIdentitiesSettings();
          }}
          className={cn(
            "inline-flex items-center gap-1 text-[11.5px] font-semibold text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300",
            focusRing,
          )}
        >
          {t("settings:repoIdentity.manageIdentities")}
          <ArrowUpRightIcon className="h-3 w-3" />
        </button>
      </div>
      <p className="mt-1.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">
        {t("settings:repoIdentity.descriptionBefore")}{" "}
        <span className="font-mono text-[12px]">git log</span>.
      </p>

      {picking ? (
        <div
          className="mt-3 space-y-2 rounded-xl border border-black/[0.07] bg-black/[0.02] p-2 dark:border-white/[0.08] dark:bg-white/[0.03]"
          role="group"
          aria-label={t("settings:repoIdentity.choicesAria")}
        >
          <ProfileChoiceRow
            title={t("settings:repoIdentity.defaultTitle")}
            subtitle={
              defaultIdentity
                ? `${defaultIdentity.name || t("settings:repoIdentity.noNameSet")} · ${defaultIdentity.email || t("settings:repoIdentity.noEmailSet")}`
                : t("settings:repoIdentity.noGlobalIdentity")
            }
            icon={<GitBranchIcon className="h-[18px] w-[18px]" />}
            active={selection.kind === "computer"}
            badges={<Badge>{t("settings:repoIdentity.globalConfigBadge")}</Badge>}
            onClick={() => {
              if (selection.kind !== "computer") void applyCommitSource(null);
              setPicking(false);
            }}
          />
          {manuals.map((p) => {
            const active = selection.kind === "manual" && selection.id === p.id;
            return (
              <ProfileChoiceRow
                key={p.id}
                title={p.label}
                subtitle={`${p.name || t("settings:repoIdentity.noNameSet")} · ${p.email || t("settings:repoIdentity.noEmailSet")}`}
                swatch={p.color}
                active={active}
                badges={
                  <>
                    {p.isDefault && <Badge tone="amber">{t("settings:repoIdentity.suggested")}</Badge>}
                    {signingLabel(p) && <Badge>{signingLabel(p)}</Badge>}
                    {active && <HintBadges selection={selection} />}
                  </>
                }
                onClick={() => {
                  if (!active) void applyCommitSource({ kind: "manual", id: p.id });
                  setPicking(false);
                }}
              />
            );
          })}
          <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] px-1 pt-2 dark:border-white/[0.07]">
            <button type="button"
              onClick={() => {
                closeRepoSettings();
                openIdentitiesSettings({ kind: "new" });
              }}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-neutral-500 hover:bg-black/[0.05] hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200",
                focusRing,
              )}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              {t("settings:repoIdentity.newIdentity")}
            </button>
            <button type="button"
              onClick={() => setPicking(false)}
              className={cn(
                "inline-flex h-8 items-center rounded-lg border border-black/10 px-3 text-[12.5px] font-semibold text-neutral-700 hover:bg-black/[0.04] dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/[0.06]",
                focusRing,
              )}
            >
              {t("common:actions.cancel")}
            </button>
          </div>
        </div>
      ) : selection.kind === "unmanaged" ? (
        <>
          <UnmanagedIdentityCard
            name={effectiveName}
            email={effectiveEmail}
            signed={Boolean(repoIdentity?.gpgSign || repoIdentity?.tagGpgSign)}
            onSave={adoptAsIdentity}
            onClear={() => void applyCommitSource(null)}
          />
          <button type="button"
            onClick={() => setPicking(true)}
            className={cn(
              "mt-2 text-[12px] font-medium text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            {t("settings:repoIdentity.chooseDifferent")}
          </button>
        </>
      ) : (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-black/[0.07] bg-black/[0.02] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
          {selectedManual ? (
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-[11px] font-bold text-white"
              style={{ background: selectedManual.color }}
              aria-hidden
            >
              {profileInitials(selectedManual.label)}
            </span>
          ) : (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-black/[0.06] text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-300">
              <GitBranchIcon className="h-[18px] w-[18px]" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold text-neutral-900 dark:text-white">
                {selectedManual ? selectedManual.label : t("settings:repoIdentity.defaultTitle")}
              </span>
              {selectedManual ? (
                <>
                  {selectedManual.isDefault && <Badge tone="amber">{t("settings:repoIdentity.suggested")}</Badge>}
                  {signingLabel(selectedManual) && <Badge>{signingLabel(selectedManual)}</Badge>}
                  <HintBadges selection={selection} />
                </>
              ) : (
                <Badge>{t("settings:repoIdentity.globalConfigBadge")}</Badge>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[12px] text-neutral-500 dark:text-neutral-400">
              {selectedManual
                ? `${selectedManual.name || t("settings:repoIdentity.noNameSet")} · ${selectedManual.email || t("settings:repoIdentity.noEmailSet")}`
                : defaultIdentity
                  ? `${defaultIdentity.name || t("settings:repoIdentity.noNameSet")} · ${defaultIdentity.email || t("settings:repoIdentity.noEmailSet")}`
                  : t("settings:repoIdentity.noGlobalIdentity")}
            </div>
          </div>
          <button type="button"
            onClick={() => setPicking(true)}
            className={cn(
              "h-8 shrink-0 rounded-lg px-3 text-[12.5px] font-medium text-neutral-500 transition hover:bg-black/[0.06] hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            {t("settings:repoIdentity.change")}
          </button>
        </div>
      )}
    </div>
  );
}

function UnmanagedIdentityCard({
  name,
  email,
  signed,
  onSave,
  onClear,
}: {
  name: string;
  email: string;
  signed: boolean;
  onSave: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="mt-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <UserIcon className="h-[19px] w-[19px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-neutral-900 dark:text-white">
              {t("repoIdentity.unmanagedTitle")}
            </span>
            {signed && <Badge>{t("repoIdentity.signed")}</Badge>}
          </div>
          <div className="mt-0.5 truncate font-mono text-[12px] text-neutral-600 dark:text-neutral-300">
            {name || t("repoIdentity.noNameSet")} · {email || t("repoIdentity.noEmailSet")}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button"
              onClick={onSave}
              className={cn(
                "inline-flex h-8 items-center rounded-lg bg-emerald-600 px-3 text-[12.5px] font-semibold text-white hover:bg-emerald-500",
                focusRing,
              )}
            >
              {t("repoIdentity.saveAsProfile")}
            </button>
            <button type="button"
              onClick={onClear}
              className={cn(
                "inline-flex h-8 items-center rounded-lg border border-black/10 px-3 text-[12.5px] font-semibold text-neutral-700 hover:bg-black/[0.04] dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/[0.06]",
                focusRing,
              )}
            >
              {t("repoIdentity.clearUseDefault")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
