import { describe, expect, it } from "vitest";
import {
  bakedModelParamChips,
  coveredBakedParamKeys,
  formatModelParams,
  isPackageRunnerCommand,
  parseModelParams,
  readinessOf,
  uniqueAgentName,
} from "./acpFields";

describe("parseModelParams / bakedModelParamChips", () => {
  it("reads Cursor-style key=value params and Codex bare effort suffixes", () => {
    expect(parseModelParams("grok-4.5[effort=high,fast=true]")).toEqual({
      effort: "high",
      fast: "true",
    });
    expect(parseModelParams("gpt-5.6-sol[context=272k,reasoning=medium,fast=false]")).toEqual({
      context: "272k",
      reasoning: "medium",
      fast: "false",
    });
    expect(parseModelParams("gpt-5.6-sol[low]")).toEqual({ effort: "low" });
    expect(parseModelParams("default[]")).toEqual({});
    expect(parseModelParams("plain")).toEqual({});
  });

  it("surfaces effort/fast chips and skips keys covered by editable config options", () => {
    expect(bakedModelParamChips("grok-4.5[effort=high,fast=true]")).toEqual([
      { key: "effort", label: "Effort", value: "high" },
      { key: "fast", label: "Fast", value: "true" },
    ]);
    expect(formatModelParams("grok-4.5[effort=high,fast=true]")).toBe("effort=high · fast=true");
    // Codex already has Effort / Fast selectors — don't duplicate them as chips.
    const covered = coveredBakedParamKeys([
      { id: "reasoning_effort", category: "thought_level" },
      { id: "fast-mode", category: "model_config" },
    ]);
    expect(bakedModelParamChips("gpt-5.6-sol[low]", covered)).toEqual([]);
  });
});

describe("readinessOf", () => {
  it("does not credit a package runner as proof the adapter is installed", () => {
    // Every machine with Node has `npx`, so the rows for the two flagship
    // adapters were green before either had ever been fetched or run.
    expect(readinessOf("npx -y @agentclientprotocol/codex-acp", true)).toBe("unproven");
    expect(readinessOf("bunx some-acp", true)).toBe("unproven");
    // A CLI that *is* the adapter resolves to itself — PATH is real evidence.
    expect(readinessOf("cursor-agent acp", true)).toBe("ready");
    expect(readinessOf("cursor-agent acp", false)).toBe("missing");
    // Absent beats unproven: nothing to launch is the stronger fact.
    expect(readinessOf("npx -y @agentclientprotocol/codex-acp", false)).toBe("missing");
  });

  it("matches the runner by file name, extension and casing aside", () => {
    expect(isPackageRunnerCommand("  NPX -y pkg")).toBe(true);
    // A path with spaces reaches here quoted, exactly as the user typed it.
    expect(isPackageRunnerCommand('"C:\\Program Files\\nodejs\\npx.cmd" -y pkg')).toBe(true);
    expect(isPackageRunnerCommand("C:\\tools\\npx.cmd -y pkg")).toBe(true);
    expect(isPackageRunnerCommand("/usr/local/bin/npx -y pkg")).toBe(true);
    expect(isPackageRunnerCommand("npx-lookalike acp")).toBe(false);
    expect(isPackageRunnerCommand("")).toBe(false);
  });
});

describe("uniqueAgentName", () => {
  it("numbers repeats so two agents on one adapter stay tellable apart", () => {
    // The menu lists agents by name, so a second "Cursor" would be
    // indistinguishable exactly where the choice is made.
    expect(uniqueAgentName("Cursor", [])).toBe("Cursor");
    expect(uniqueAgentName("Cursor", ["Cursor"])).toBe("Cursor 2");
    expect(uniqueAgentName("Cursor", ["Cursor", "Cursor 2"])).toBe("Cursor 3");
    // Clashes are matched case- and whitespace-insensitively, since that is how
    // they read to a human scanning the menu.
    expect(uniqueAgentName("Cursor", ["  cursor "])).toBe("Cursor 2");
    // A gap is reused rather than skipped past.
    expect(uniqueAgentName("Cursor", ["Cursor", "Cursor 3"])).toBe("Cursor 2");
  });
});
