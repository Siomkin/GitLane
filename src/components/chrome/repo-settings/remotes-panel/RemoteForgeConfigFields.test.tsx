import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ForgeKind } from "@/lib/api";
import { RemoteForgeConfigFields, type RemoteForgeConfigFieldsProps } from "./RemoteForgeConfigFields";

const baseProps = (over: Partial<RemoteForgeConfigFieldsProps> = {}): RemoteForgeConfigFieldsProps => ({
  remoteName: "origin",
  forgeValue: "",
  webUrlValue: "",
  webUrlPlaceholder: "https://git.example.com:3000",
  webUrlError: null,
  canProbe: true,
  busy: false,
  probeState: { status: "idle" },
  onForgeChange: vi.fn(),
  onWebUrlChange: vi.fn(),
  onDetect: vi.fn(),
  ...over,
});

describe("RemoteForgeConfigFields", () => {
  it("renders Forge type select, Detect button, and Web & API Base URL input", () => {
    const props = baseProps();
    render(<RemoteForgeConfigFields {...props} />);

    const select = screen.getByLabelText("Forge type for origin");
    expect(select).toHaveValue("");
    fireEvent.change(select, { target: { value: ForgeKind.Gitea } });
    expect(props.onForgeChange).toHaveBeenCalledWith(ForgeKind.Gitea);

    fireEvent.click(screen.getByRole("button", { name: "Detect" }));
    expect(props.onDetect).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText("Web and API base URL for origin");
    fireEvent.change(input, { target: { value: "https://git.example.com:3000" } });
    expect(props.onWebUrlChange).toHaveBeenCalledWith("https://git.example.com:3000");
  });

  it("renders probing, detected (with and without version), notFound, and error probe states", () => {
    const { rerender } = render(
      <RemoteForgeConfigFields {...baseProps({ probeState: { status: "probing" } })} />,
    );
    expect(screen.getByText("Probing server…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Detect" })).toBeDisabled();

    rerender(
      <RemoteForgeConfigFields
        {...baseProps({ probeState: { status: "detected", kind: ForgeKind.Gitea, version: "1.22.3" } })}
      />,
    );
    expect(screen.getByText("Detected Gitea 1.22.3")).toBeInTheDocument();

    rerender(
      <RemoteForgeConfigFields
        {...baseProps({ probeState: { status: "detected", kind: ForgeKind.Forgejo, version: null } })}
      />,
    );
    expect(screen.getByText("Detected Forgejo")).toBeInTheDocument();

    rerender(<RemoteForgeConfigFields {...baseProps({ probeState: { status: "notFound" } })} />);
    expect(screen.getByText(/No Gitea or Forgejo server responded/)).toBeInTheDocument();

    rerender(
      <RemoteForgeConfigFields
        {...baseProps({ probeState: { status: "error", message: "timed out" } })}
      />,
    );
    expect(screen.getByText("Could not probe server: timed out")).toBeInTheDocument();
  });

  it("shows inline validation error and disables Detect when canProbe is false", () => {
    render(
      <RemoteForgeConfigFields
        {...baseProps({ canProbe: false, webUrlError: "Web URL must start with http:// or https://." })}
      />,
    );
    expect(screen.getByRole("button", { name: "Detect" })).toBeDisabled();
    expect(screen.getByText("Web URL must start with http:// or https://.")).toBeInTheDocument();
    expect(screen.getByLabelText("Web and API base URL for origin")).toHaveAttribute("aria-invalid", "true");
  });
});
