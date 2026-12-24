# Proposal

## Why

Small pieces of the Rust backend are written several times:

- The four forge providers each look up the account's keychain token, and three have their own identical JSON-parse helper.
- `working_changes` in `git/status/working.rs` is 179 lines, with near-identical staged and unstaged halves. It is the longest function in the crate apart from the command registration list.
- 17 test modules define their own temporary folder or repository type, although `test_support::PrivateTempDir` exists.

There is no GitHub issue. This change touches **Rust only**. Specs are skipped: it is a refactor with no behaviour change.

## What Changes

- **Forge token lookup:** one helper that reads the keychain token for a provider and account. Each provider keeps its own handling of a missing token.
- **Forge JSON parsing:** one helper used by GitLab, Bitbucket and Gitea.
- **Working status:** split `working_changes` into the staged status, the unstaged status, the shared path-and-previous-path lookup, and the bounded probe of an untracked file.
- **Test fixtures:** plain temporary folders use `PrivateTempDir`, and the six `TestRepo` copies in `git/write/` share one type in `test_support`.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

_None._ `skip_specs` is set: pure refactor.

## Decisions

- **The token helper returns `Option`.** What a missing token means differs: GitLab falls back to `glab`, and GitHub, Bitbucket and Gitea report their own sign-in guidance. The helper must not decide that.
- **The parse helper lives in `forge/rest.rs`,** which the three REST providers already share. Gitea's message starts with a capital "Failed" today and takes the common lowercase form. Origin keeps its own helper because its message names Origin.
- **Owner/repo splitting stays separate.** Gitea and Origin share only a one-line check and report different errors.
- **The status helpers stay in `working.rs`** unless the file passes 400 lines (383 now); then they move to the existing `status/working/` folder.
- **Area-specific test repositories stay.** `read`, `forge`, `conflicts` and `write/tests` have fixtures with their own setup.

## Risks

- **Secrets:** the token helper handles provider tokens. It must return the token only to the provider, never log it, and keep the current keychain error conversion. No token crosses IPC and no command changes.
- **Status output must not change.** Renames, intent-to-add files and binary detection depend on the order of the checks. The existing status suite covers them.

## Non-goals

- A generic REST provider, or sharing the providers' request code.
- Renaming the `Github*` types that serve every forge.
- Splitting `discard_all::capture_once` (it guards a destructive action) or the inline test modules over 150 lines. Split those when next changing them.
- Unifying the wording wrappers in the two lease modules, which are deliberate (GL-302).

## Impact

`git/forge/` (`gh_provider.rs`, `gitlab/`, `bitbucket/`, `gitea/`, `rest.rs`), `git/status/working.rs`, `test_support.rs`, and the test modules listed in tasks.md.
