// The repo store's type surface, split by what it describes: the view-state
// shapes (`views`), the published git data (`data`), the non-write actions
// (`actions`), and the git write actions (`writeActions`).

import type { StoreApi } from "zustand";

import type { RepoActions } from "./types/actions";
import type { RepoDataState } from "./types/data";
import type { RepoWriteActions } from "./types/writeActions";

export * from "./types/views";
export * from "./types/data";
export type { RemoteConfigUpdate, RepoActions } from "./types/actions";
export type { RepoWriteActions, WorktreeRebaseTarget } from "./types/writeActions";

export interface RepoState extends RepoDataState, RepoActions, RepoWriteActions {}

export type RepoSet = StoreApi<RepoState>["setState"];
export type RepoGet = StoreApi<RepoState>["getState"];
