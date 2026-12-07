// Inline editor for creating or editing a git profile (Zone A). Controlled
// fields; Save is gated on a label, name, and well-formed email. Signing is
// optional — a signing key (picked from the user's keys or pasted) plus the
// commit.gpgsign / tag.gpgsign toggles.

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import {
  isValidEmail,
  profileInitials,
  type GitProfile,
  type ProfileDraft,
} from "@/lib/profiles";
import { SigningKeyField } from "./SigningKeyField";
import { CloseIcon } from "@/components/ui/icons";

const inputCls =
  "w-full h-10 px-3.5 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.04] text-[13.5px] text-neutral-900 dark:text-white outline-none focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const fieldLabelCls =
  "block text-[11px] font-semibold tracking-[0.08em] text-neutral-400 dark:text-neutral-500 mb-1.5";

export function ProfileEditor({
  profile,
  prefill,
  onSave,
  onCancel,
  onSetDefault,
  onDelete,
}: {
  /** The profile being edited, or `null` to create a new one. */
  profile: GitProfile | null;
  /** Seed values for a new profile (e.g. adopting an unmanaged local identity). */
  prefill?: Partial<Pick<GitProfile, "name" | "email" | "signingKey" | "gpgFormat" | "gpgSign" | "tagGpgSign">>;
  onSave: (draft: ProfileDraft) => void;
  onCancel: () => void;
  onSetDefault?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const seed = profile ?? prefill;
  const [label, setLabel] = useState(profile?.label ?? "");
  const [name, setName] = useState(seed?.name ?? "");
  const [email, setEmail] = useState(seed?.email ?? "");
  const [signingKey, setSigningKey] = useState(seed?.signingKey ?? "");
  const [gpgFormat, setGpgFormat] = useState<"openpgp" | "ssh">(seed?.gpgFormat ?? "openpgp");
  const [gpgSign, setGpgSign] = useState(seed?.gpgSign ?? false);
  const [tagGpgSign, setTagGpgSign] = useState(seed?.tagGpgSign ?? false);
  const labelId = useId();
  const nameId = useId();
  const emailId = useId();

  const hasKey = signingKey.trim() !== "";
  const valid = label.trim() !== "" && name.trim() !== "" && isValidEmail(email);

  const submit = () => {
    if (!valid) return;
    onSave({
      id: profile?.id,
      label: label.trim(),
      name: name.trim(),
      email: email.trim(),
      signingKey: hasKey ? signingKey.trim() : undefined,
      gpgFormat: hasKey ? gpgFormat : undefined,
      // Independent of the key: git can sign with the user's default key when
      // no explicit signingKey is set (commit.gpgsign without user.signingkey).
      gpgSign,
      tagGpgSign,
    });
  };

  return (
    <div className="rounded-xl border border-[color:var(--accent)]/40 bg-white dark:bg-neutral-800 shadow-sm p-4">
      <div className="flex items-center gap-3">
        <span
          className="w-9 h-9 shrink-0 rounded-[10px] grid place-items-center text-white text-[12px] font-bold"
          style={{ background: profile?.color ?? "var(--accent)" }}
        >
          {profileInitials(label || profile?.label || "New")}
        </span>
        <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
          {profile ? t("settings:identities.editor.editTitle") : t("settings:identities.editor.newTitle")}
        </div>
        <button type="button"
          onClick={onCancel}
          aria-label={t("common:actions.cancel")}
          className={cn(
            "ml-auto w-7 h-7 grid place-items-center rounded-lg text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 transition",
            focusRing,
          )}
        >
          <CloseIcon strokeWidth="2" className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-4">
        <label htmlFor={labelId} className={fieldLabelCls}>
          {t("settings:identities.editor.identityNameLabel")}
        </label>
        <input
          id={labelId}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t("settings:identities.editor.identityNamePlaceholder")}
          className={inputCls}
        />
      </div>

      <div className="mt-3.5 grid grid-cols-2 gap-3.5">
        <div>
          <label htmlFor={nameId} className={fieldLabelCls}>
            {t("settings:identities.editor.nameLabel")}
          </label>
          <input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("settings:identities.editor.namePlaceholder")}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor={emailId} className={fieldLabelCls}>
            {t("settings:identities.editor.emailLabel")}
          </label>
          <input
            id={emailId}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("settings:identities.editor.emailPlaceholder")}
            className={cn(inputCls, "font-mono")}
          />
        </div>
      </div>

      <div className="mt-3.5">
        <span className={fieldLabelCls}>
          {t("settings:identities.editor.commitSigningLabel")}{" "}
          <span className="font-normal lowercase tracking-normal text-neutral-300 dark:text-neutral-600">
            {t("settings:identities.editor.commitSigningOptional")}
          </span>
        </span>
        <SigningKeyField
          value={signingKey}
          format={gpgFormat}
          onChange={(v, f) => {
            setSigningKey(v);
            setGpgFormat(f);
          }}
        />
      </div>

      <div className="mt-3.5 rounded-lg border border-black/[0.06] bg-black/[0.03] dark:border-white/[0.07] dark:bg-white/[0.04]">
        <ToggleRow
          on={gpgSign}
          onToggle={() => setGpgSign((v) => !v)}
          label={t("settings:identities.editor.signCommitsLabel")}
          config="commit.gpgsign"
          hint={
            hasKey
              ? t("settings:identities.editor.signCommitsHintWithKey", {
                  format: gpgFormat === "ssh" ? "SSH" : "GPG",
                })
              : t("settings:identities.editor.signCommitsHintDefault")
          }
        />
        <div className="border-t border-black/[0.06] dark:border-white/[0.07]" />
        <ToggleRow
          on={tagGpgSign}
          onToggle={() => setTagGpgSign((v) => !v)}
          label={t("settings:identities.editor.signTagsLabel")}
          config="tag.gpgsign"
          hint={t("settings:identities.editor.signTagsHint")}
        />
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button type="button"
          disabled={!valid}
          onClick={submit}
          className={cn(
            "h-9 px-4 rounded-lg text-[13px] font-semibold text-white shadow-sm transition",
            valid ? "bg-[var(--accent)] hover:brightness-110 active:scale-[0.97]" : "bg-black/[0.12] dark:bg-white/[0.12] cursor-not-allowed",
            focusRing,
          )}
        >
          {t("settings:identities.editor.saveButton")}
        </button>
        <button type="button"
          onClick={onCancel}
          className={cn(
            "h-9 px-3.5 rounded-lg text-[13px] font-semibold text-neutral-600 dark:text-neutral-300 border border-black/10 dark:border-white/[0.12] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition",
            focusRing,
          )}
        >
          {t("common:actions.cancel")}
        </button>
        <div className="ml-auto flex items-center gap-1">
          {onSetDefault && (
            <button type="button"
              onClick={onSetDefault}
              className={cn(
                "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12.5px] font-semibold text-neutral-500 dark:text-neutral-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition",
                focusRing,
              )}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                <path d="M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.3l6.5-.9z" />
              </svg>
              {t("settings:identities.editor.setAsDefault")}
            </button>
          )}
          {onDelete && (
            <button type="button"
              onClick={onDelete}
              className={cn(
                "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12.5px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition",
                focusRing,
              )}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              </svg>
              {t("common:actions.delete")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** One signing toggle row (Sign commits / Sign tags) inside the signing card. */
function ToggleRow({
  on,
  onToggle,
  label,
  config,
  hint,
}: {
  on: boolean;
  onToggle: () => void;
  label: string;
  config: string;
  hint: string;
}) {
  return (
    <div className="flex items-center gap-3 p-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          "shrink-0 w-9 h-5 rounded-full p-0.5 flex transition-colors",
          on ? "bg-[var(--accent)] justify-end" : "bg-black/15 dark:bg-white/20 justify-start",
          focusRing,
        )}
      >
        <span className="w-4 h-4 rounded-full bg-white shadow-sm" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-neutral-800 dark:text-neutral-100">
          {label} <span className="font-mono text-[11.5px] text-neutral-400 dark:text-neutral-500">{config}</span>
        </div>
        <div className="text-[11.5px] text-neutral-500 dark:text-neutral-400">{hint}</div>
      </div>
    </div>
  );
}
