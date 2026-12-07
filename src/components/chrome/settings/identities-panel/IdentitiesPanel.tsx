// Settings → Identities (GL-130, flattened): the saved identity cards — plain
// name + email (+ optional signing) — with the read-only "Default git identity"
// (global git config) row on top. Accounts are NOT here: they authenticate (see the Accounts tab) and
// only contribute one-click prefills when creating a card. The container owns
// loading + the page header; the section owns its presentation and store
// wiring.

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useIdentities } from "@/store/identities";
import { ThisComputerRow } from "./ThisComputerRow";
import { ManualIdentitiesSection } from "./ManualIdentitiesSection";

export function IdentitiesPanel() {
  const { t } = useTranslation("settings");
  const defaultIdentity = useIdentities((s) => s.defaultIdentity);
  const loadIdentities = useIdentities((s) => s.loadIdentities);
  const loadDefaultIdentity = useIdentities((s) => s.loadDefaultIdentity);

  useEffect(() => {
    loadIdentities();
    void loadDefaultIdentity();
  }, [loadIdentities, loadDefaultIdentity]);

  return (
    <>
      <div>
        <h2 className="text-[19px] font-bold tracking-tight text-neutral-900 dark:text-white">
          {t("identities.title")}
        </h2>
        <p className="mt-1.5 max-w-[520px] text-[13px] leading-snug text-neutral-600 dark:text-neutral-300 text-pretty">
          {t("identities.subtitleBefore")}{" "}
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">
            {t("identities.subtitleEmphasis")}
          </span>{" "}
          {t("identities.subtitleAfter")}
        </p>
      </div>

      <div className="mt-6">
        <ThisComputerRow identity={defaultIdentity} />
      </div>

      <ManualIdentitiesSection />
    </>
  );
}
