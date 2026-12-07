import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { relativeSince } from "@/lib/prs";

type PrUpdatedStatusProps = {
  loading: boolean;
  fetchedAt: number | null;
};

export function PrUpdatedStatus({ loading, fetchedAt }: PrUpdatedStatusProps) {
  const { t } = useTranslation("pulls");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!fetchedAt) return;

    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [fetchedAt]);

  return (
    <span>
      {loading
        ? t("list.updating")
        : fetchedAt
          ? t("list.updatedAgo", { age: relativeSince(fetchedAt, now) })
          : t("list.notLoaded")}
    </span>
  );
}
