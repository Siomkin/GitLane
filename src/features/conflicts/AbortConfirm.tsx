import { useTranslation } from "react-i18next";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogTitle,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";
import type { ActiveOperationKind } from "@/store/repo";

export const AbortConfirm = ({
  kind,
  onCancel,
  onConfirm,
}: {
  kind: ActiveOperationKind;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  const operation = t(`operations.${kind}.lower`);
  const title = t("abort.title", { operation });
  const body =
    kind === "carry"
      ? t("abort.carryBody")
      : t("abort.defaultBody", { kind, operation });
  return (
    <ModalFrame z={DIALOG_LAYER.Top} label={title} onDismiss={onCancel}>
      <DialogTitle>{title}</DialogTitle>
      <p className="mt-2 text-pretty text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
        {body}
      </p>
      <DialogFooter>
        <DialogCancelButton onClick={onCancel}>{t("abort.keepResolving")}</DialogCancelButton>
        <DialogPrimaryButton danger onClick={onConfirm}>
          {t("abort.confirm", { operation })}
        </DialogPrimaryButton>
      </DialogFooter>
    </ModalFrame>
  );
};
