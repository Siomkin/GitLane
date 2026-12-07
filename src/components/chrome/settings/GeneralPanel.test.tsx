import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLanguageSync } from "@/hooks/useResolvedLanguage";
import { useUi } from "@/store/ui";
import { GeneralPanel } from "./GeneralPanel";

function GeneralPanelWithLanguageSync() {
  useLanguageSync();
  return <GeneralPanel />;
}

beforeEach(() => {
  useUi.setState({ showCommitNodeIcons: true, language: "system" });
});

describe("GeneralPanel commit-node preference", () => {
  it("defaults to icons and persists the classic-dot choice", () => {
    expect(useUi.getInitialState().showCommitNodeIcons).toBe(true);
    render(<GeneralPanel />);
    const toggle = screen.getByRole("switch", { name: "Show commit icons" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);

    expect(useUi.getState().showCommitNodeIcons).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { showCommitNodeIcons?: boolean };
    };
    expect(persisted.state?.showCommitNodeIcons).toBe(false);
  });
});

describe("GeneralPanel language selector", () => {
  it("lists System (Auto) and native autonyms, persists the selection, and live-switches", async () => {
    render(<GeneralPanelWithLanguageSync />);

    const select = screen.getByRole("combobox", { name: "Language" });
    expect(select).toHaveValue("system");
    expect(screen.getByRole("option", { name: "System (Auto)" })).toHaveValue("system");
    expect(screen.getByRole("option", { name: "English" })).toHaveValue("en");
    expect(screen.getByRole("option", { name: "简体中文" })).toHaveValue("zh-CN");

    fireEvent.change(select, { target: { value: "zh-CN" } });

    expect(useUi.getState().language).toBe("zh-CN");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { language?: string };
    };
    expect(persisted.state?.language).toBe("zh-CN");

    await waitFor(() => {
      expect(screen.getByText("通用")).toBeInTheDocument();
      expect(screen.getByText("外观与布局偏好设置。")).toBeInTheDocument();
      expect(document.documentElement.lang).toBe("zh-CN");
    });

    // Native autonyms stay recognizable even when switched to Simplified Chinese.
    expect(screen.getByRole("option", { name: "跟随系统（自动）" })).toHaveValue("system");
    expect(screen.getByRole("option", { name: "English" })).toHaveValue("en");
    expect(screen.getByRole("option", { name: "简体中文" })).toHaveValue("zh-CN");
  });
});
