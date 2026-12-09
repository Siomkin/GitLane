import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useLanguageSync } from "@/hooks/useResolvedLanguage";
import { NavViewMode, useUi } from "@/store/ui";
import { GeneralPanel } from "./GeneralPanel";

function GeneralPanelWithLanguageSync() {
  useLanguageSync();
  return <GeneralPanel />;
}

beforeEach(() => {
  useUi.setState({ showCommitNodeIcons: true, language: "system", navViewMode: NavViewMode.Tree });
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
    const options = within(select).getAllByRole("option") as HTMLOptionElement[];
    expect(options.map((option) => [option.value, option.textContent])).toEqual([
      ["system", "System (Auto)"],
      ["de", "Deutsch"],
      ["en", "English"],
      ["es", "Español"],
      ["fr", "Français"],
      ["ru", "Русский"],
      ["zh-CN", "简体中文"],
    ]);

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

describe("GeneralPanel branch & tag navigator grouping preference", () => {
  it("defaults to Tree, persists switching to Flat, and reflects external store updates", () => {
    expect(useUi.getInitialState().navViewMode).toBe(NavViewMode.Tree);
    render(<GeneralPanel />);

    const group = screen.getByRole("radiogroup", { name: "Branch and tag grouping" });
    const treeRadio = within(group).getByRole("radio", { name: "Tree" });
    const flatRadio = within(group).getByRole("radio", { name: "Flat" });

    expect(treeRadio).toHaveAttribute("aria-checked", "true");
    expect(flatRadio).toHaveAttribute("aria-checked", "false");

    fireEvent.click(flatRadio);

    expect(useUi.getState().navViewMode).toBe(NavViewMode.Flat);
    expect(treeRadio).toHaveAttribute("aria-checked", "false");
    expect(flatRadio).toHaveAttribute("aria-checked", "true");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { navViewMode?: string };
    };
    expect(persisted.state?.navViewMode).toBe(NavViewMode.Flat);

    // External store updates (e.g. from BranchNavigator's inline toggle) reflect immediately.
    act(() => {
      useUi.getState().setNavViewMode(NavViewMode.Tree);
    });
    expect(treeRadio).toHaveAttribute("aria-checked", "true");
    expect(flatRadio).toHaveAttribute("aria-checked", "false");

    // Degrades safely if store holds a corrupt value.
    act(() => {
      useUi.setState({ navViewMode: NavViewMode.Flat });
    });
    expect(flatRadio).toHaveAttribute("aria-checked", "true");
    act(() => {
      useUi.setState({ navViewMode: "grid" as never });
    });
    expect(treeRadio).toHaveAttribute("aria-checked", "true");
    expect(flatRadio).toHaveAttribute("aria-checked", "false");
  });
});
