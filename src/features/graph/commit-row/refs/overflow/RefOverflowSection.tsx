import type { ReactNode } from "react";

export function RefOverflowSection({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text3)]">
        {heading}
      </h3>
      <div className="flex flex-wrap items-center gap-1.5 [&>span]:max-w-full">{children}</div>
    </section>
  );
}
