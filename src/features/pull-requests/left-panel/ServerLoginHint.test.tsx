import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { ForgeServerLogin } from "@/lib/api";
import { useRemoteSessions } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { ServerLoginHint } from "./ServerLoginHint";

const PATH = "ssh://devbox/srv/app";
const base: ForgeServerLogin = {
  provider: "gh",
  host: "github.com",
  installed: true,
  supported: true,
  requiredVersion: null,
  login: null,
};

function show(login: ForgeServerLogin, path = PATH) {
  // The hook re-asks the server on mount; keep answering with the same status.
  invokeMock.mockResolvedValue(login);
  useRemoteSessions.setState({ serverLogins: { [path]: login }, byOrigin: {} });
  useRepo.setState({ summary: { path } as unknown as ReturnType<typeof useRepo.getState>["summary"] });
  return render(<ServerLoginHint />);
}

beforeEach(() => {
  invokeMock.mockReset();
});

describe("ServerLoginHint", () => {
  it("builds no command from a host that isn't a plain hostname", () => {
    show({ ...base, host: "github.com;touch x" });
    expect(screen.queryByText(/auth login/)).not.toBeInTheDocument();
  });
});
