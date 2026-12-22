import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { getActiveLocale } from "@/lib/i18n";
import { useUi } from "@/store/ui";
import { useLanguageSync, useResolvedLanguage } from "./useResolvedLanguage";

describe("useResolvedLanguage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useUi.setState({ language: "system" });
  });

  it("returns explicit language preferences regardless of OS languages", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
    useUi.setState({ language: "zh-CN" });

    const { result } = renderHook(() => useResolvedLanguage());
    expect(result.current).toBe("zh-CN");

    act(() => {
      useUi.getState().setLanguage("en");
    });
    expect(result.current).toBe("en");
  });

  it("auto-detects OS languages when preference is system", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["zh-Hans-CN", "en-US"]);
    useUi.setState({ language: "system" });

    const { result } = renderHook(() => useResolvedLanguage());
    expect(result.current).toBe("zh-CN");
  });

  it("updates live when the browser fires a window languagechange event", () => {
    let osLanguages: readonly string[] = ["en-US"];
    vi.spyOn(navigator, "languages", "get").mockImplementation(() => osLanguages);
    useUi.setState({ language: "system" });

    const { result } = renderHook(() => useResolvedLanguage());
    expect(result.current).toBe("en");

    act(() => {
      osLanguages = ["zh-CN", "en-US"];
      window.dispatchEvent(new Event("languagechange"));
    });
    expect(result.current).toBe("zh-CN");

    act(() => {
      osLanguages = ["fr-FR"];
      window.dispatchEvent(new Event("languagechange"));
    });
    expect(result.current).toBe("fr");

    act(() => {
      osLanguages = ["ja-JP"];
      window.dispatchEvent(new Event("languagechange"));
    });
    expect(result.current).toBe("ja");

    act(() => {
      osLanguages = ["ko-KR"];
      window.dispatchEvent(new Event("languagechange"));
    });
    expect(result.current).toBe("en");
  });
});

describe("useLanguageSync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useUi.setState({ language: "system" });
  });

  it("applies the resolved locale to i18next and syncs document.documentElement.lang", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
    useUi.setState({ language: "en" });

    renderHook(() => useLanguageSync());

    await waitFor(() => {
      expect(getActiveLocale()).toBe("en");
      expect(document.documentElement.lang).toBe("en");
    });

    act(() => {
      useUi.getState().setLanguage("zh-CN");
    });

    await waitFor(() => {
      expect(getActiveLocale()).toBe("zh-CN");
      expect(document.documentElement.lang).toBe("zh-CN");
    });

    act(() => {
      useUi.getState().setLanguage("en");
    });

    await waitFor(() => {
      expect(getActiveLocale()).toBe("en");
      expect(document.documentElement.lang).toBe("en");
    });
  });
});
