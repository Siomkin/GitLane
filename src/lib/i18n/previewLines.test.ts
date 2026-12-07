import { afterEach, describe, expect, it } from "vitest";
import { applyLocale, localizePreviewLine, resetToDefaultLocale } from "./index";

afterEach(() => resetToDefaultLocale());

describe("localizePreviewLine", () => {
  it("preserves English strings verbatim in en", () => {
    expect(localizePreviewLine("Files that will be reset or removed")).toBe(
      "Files that will be reset or removed",
    );
    expect(
      localizePreviewLine(
        "Tracked edits may be recoverable only if they were previously committed or stashed.",
      ),
    ).toBe("Tracked edits may be recoverable only if they were previously committed or stashed.");
    expect(localizePreviewLine("… and 4 more")).toBe("… and 4 more");
  });

  it("translates static, colon-headed, and patterned Rust preview lines in zh-CN", async () => {
    await applyLocale("zh-CN");

    expect(localizePreviewLine("Files that will be reset or removed")).toBe("将被重置或移除的文件");
    expect(localizePreviewLine("Remote-only commits that may be replaced:")).toBe(
      "可能被替换的仅远程提交：",
    );
    expect(
      localizePreviewLine(
        "Tracked edits may be recoverable only if they were previously committed or stashed.",
      ),
    ).toBe("已跟踪文件的修改仅在之前已提交或已储藏时才可能恢复。");
    expect(
      localizePreviewLine(
        "Untracked files Git can remove are not recoverable from the reflog; empty directories are preserved.",
      ),
    ).toBe("Git 移除的未跟踪文件无法从 reflog 恢复；空目录将被保留。");
    expect(localizePreviewLine("… and 12 more")).toBe("… 另有 12 项");
    expect(localizePreviewLine("Local branch feat points at abc1234.")).toBe("本地分支 feat 指向 abc1234。");
    expect(localizePreviewLine("Delete local branch feat")).toBe("删除本地分支 feat");
    expect(localizePreviewLine("Remote-tracking ref origin/feat currently points at abc1234.")).toBe(
      "远程跟踪引用 origin/feat 当前指向 abc1234。",
    );
    expect(localizePreviewLine("Delete feat on origin")).toBe("在 origin 上删除 feat");
    expect(localizePreviewLine("Discard rename old.ts → new.ts")).toBe("放弃重命名 old.ts → new.ts");
    expect(localizePreviewLine("Unstage and discard changes in a.ts")).toBe("取消暂存并放弃 a.ts 的更改");
    expect(localizePreviewLine("Discard unstaged changes in a.ts")).toBe("放弃 a.ts 中未暂存的更改");
    expect(
      localizePreviewLine(
        "Pushes local feat (abc1234) to origin at refs/heads/feat using refspec abc1234:refs/heads/feat.",
      ),
    ).toContain("将本地 feat (abc1234) 推送到 origin");
    expect(localizePreviewLine("Push-destination tracking snapshot: origin/feat (def5678).")).toBe(
      "推送目标跟踪快照：origin/feat (def5678)。",
    );
    expect(localizePreviewLine("Force-push feat with lease")).toBe("强制推送 feat（带安全检查）");
    expect(localizePreviewLine("Current branch/HEAD will move to abc1234.")).toBe(
      "当前分支 / HEAD 将移动到 abc1234。",
    );
    expect(localizePreviewLine("feat will move to abc1234.")).toBe("feat 将移动到 abc1234。");
    expect(localizePreviewLine("Reset hard to abc1234")).toBe("执行硬重置到 abc1234");
  });

  it("leaves commit subjects and unknown lines untouched", async () => {
    await applyLocale("zh-CN");
    expect(localizePreviewLine("abc1234 feat: preserve user commit subject")).toBe(
      "abc1234 feat: preserve user commit subject",
    );
  });
});
