import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { PrSummary } from "@/lib/prs";
import { usePulls } from "@/store/pulls";
import { PrChecksTab } from "./PrChecksTab";

const pr: PrSummary = {
  num: 42,
  state: "open",
  draft: false,
  title: "Add localization",
  branch: "feat/i18n",
  base: "main",
  author: { name: "Alex", login: "alex", initials: "AL" },
  age: "1h",
  add: 50,
  del: 5,
  changedFiles: 3,
  url: "https://github.com/x/y/pull/42",
  mergeable: "MERGEABLE",
};

describe("PrChecksTab", () => {
  beforeEach(() => {
    usePulls.setState({
      prResources: {
        ...usePulls.getState().prResources,
        checks: { data: {}, slots: {}, errors: {} },
      },
    });
  });

  it("renders loading, empty, and check list states", () => {
    const { rerender } = render(<PrChecksTab pr={pr} />);
    expect(screen.getByText("Loading checks…")).toBeInTheDocument();

    usePulls.setState({
      prResources: {
        ...usePulls.getState().prResources,
        checks: { data: { 42: [] }, slots: {}, errors: {} },
      },
    });
    rerender(<PrChecksTab pr={pr} />);
    expect(screen.getByText("No checks on this PR.")).toBeInTheDocument();

    usePulls.setState({
      prResources: {
        ...usePulls.getState().prResources,
        checks: {
          data: {
            42: [
              { name: "CI / test", state: "pass" },
              { name: "CI / lint", state: "fail" },
              { name: "CI / build", state: "pending" },
              { name: "CI / skip", state: "skipped" },
            ],
          },
          slots: {},
          errors: {},
        },
      },
    });
    rerender(<PrChecksTab pr={pr} />);
    expect(screen.getByText("CI / test")).toBeInTheDocument();
    expect(screen.getByText("CI / lint")).toBeInTheDocument();
  });
});
