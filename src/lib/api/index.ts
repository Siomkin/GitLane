export * from "./cliLauncher";
export * from "./diagnostics";
export * from "./events";
export * from "./externalEditors";
export * from "./git";
export { CommandError, isCommandError, toCommandError } from "./invoke";
export * from "./github";
export * from "./providers";
export * from "./remote";
export * from "./terminal";

import { cliLauncherApi } from "./cliLauncher";
import { externalEditorsApi } from "./externalEditors";
import { gitApi } from "./git";
import { githubApi } from "./github";
import { providersApi } from "./providers";
import { remoteApi } from "./remote";
import { terminalApi } from "./terminal";

export const api = {
  ...gitApi,
  ...githubApi,
  ...providersApi,
  ...remoteApi,
  ...terminalApi,
  ...externalEditorsApi,
  ...cliLauncherApi,
};
