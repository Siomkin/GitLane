// What a connection method covers, as the four tiles every method panel shows
// (fetch/pull, push, pull requests, stored by). Pure; each provider's
// `methods.ts` fills the values.

import { i18n } from "@/lib/i18n";

/** `yes`: works; `muted`: needs something else; `plain`: a fact, not a verdict. */
export type CapabilityTone = "yes" | "muted" | "plain";

export interface Capability {
  label: string;
  value: string;
  tone: CapabilityTone;
}

/** The four tiles in their fixed order; fetch and pull always work. */
export const capabilityRows = (push: string, prs: Capability, storedBy: string): Capability[] => [
  {
    label: i18n.t("settings:accounts.connect.tiles.fetchPull"),
    value: i18n.t("settings:accounts.connect.tiles.yes"),
    tone: "yes",
  },
  { label: i18n.t("settings:accounts.connect.tiles.push"), value: push, tone: "yes" },
  prs,
  { label: i18n.t("settings:accounts.connect.tiles.storedBy"), value: storedBy, tone: "plain" },
];
