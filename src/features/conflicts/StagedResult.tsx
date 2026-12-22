// The read-only "this is what got staged" pane: line number + highlighted text,
// on the same 20px metrics as the editors above it, so switching from resolving
// to reviewing doesn't shift the rows.

import { useMemo } from "react";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { lineNoWidth, Tokens } from "./ConflictLine";
import { tokenize } from "./conflictModel";

const ROW = "grid grid-cols-[max(40px,calc(var(--line-no)+6px))_1fr] items-center font-mono text-[12px] leading-[20px]";
const NUM = "select-none pr-1.5 text-right text-neutral-300 dark:text-neutral-600";

export const StagedResult = ({ text }: { text: string }) => {
  const lines = useMemo(() => text.replace(/\n$/, "").split("\n"), [text]);
  return (
    <div className="min-h-0 flex-1 overflow-auto py-1" style={lineNoWidth(lines.length)}>
      <VirtualLines lines={lines} lineHeight={20}>
        {(i) => (
          <div className={ROW}>
            <span className={NUM}>{i + 1}</span>
            <Tokens tokens={tokenize(lines[i] ?? "")} />
          </div>
        )}
      </VirtualLines>
    </div>
  );
};
