// "How do you want to connect?" — the method switch every Connect screen opens
// with. Only the chosen method's panel renders below it.

import { useTranslation } from "react-i18next";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { sectionLabelCls } from "./MethodPanel";

export function MethodSwitch<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}) {
  const { t } = useTranslation("settings");
  const question = t("accounts.connect.question");
  return (
    <div className="flex flex-col gap-1.5">
      <span className={sectionLabelCls}>{question}</span>
      <SegmentedControl value={value} options={options} onChange={onChange} ariaLabel={question} />
    </div>
  );
}
