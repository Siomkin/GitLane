# Spec Delta

## MODIFIED Requirements

### Requirement: Provider web links keep the remote's scheme and port

Links GitLane builds to a repository's pages on its forge—including toolbar/popover links, branch and commit links, and forge help/token links—SHALL preserve the scheme, explicit port, and optional subpath of the remote's HTTP(S) URL or its configured Web URL override. Gitea and Forgejo branch links SHALL use `/src/branch/<ref>` rather than `/tree/<ref>`.

#### Scenario: Self-hosted GitLab on a custom port
- **WHEN** the remote is `https://gitlab.example.com:8443/team/app.git`
- **THEN** the "merge requests" link opens `https://gitlab.example.com:8443/team/app/-/merge_requests`

#### Scenario: SSH remote
- **WHEN** the remote is `git@gitlab.example.com:team/app.git` and no Web URL override is configured
- **THEN** links use `https://gitlab.example.com/team/app`

#### Scenario: SSH remote with a custom-port Web URL override
- **WHEN** the remote is `ssh://git@git.example.com:2222/alice/acme-api.git` with Web URL override `https://git.example.com:3000`
- **THEN** toolbar, popover, commit, and branch links preserve `:3000` (for example `https://git.example.com:3000/alice/acme-api/commit/<sha>`)

#### Scenario: Gitea or Forgejo branch link
- **WHEN** a repository is classified as Gitea or Forgejo with web URL `https://git.example.com:3000/alice/acme-api` and the user opens branch `feat/oauth` on the forge
- **THEN** GitLane opens `https://git.example.com:3000/alice/acme-api/src/branch/feat/oauth`

#### Scenario: Provider popover and Remotes display preserve explicit ports
- **WHEN** a remote resolves to `https://git.example.com:3000/alice/acme-api`
- **THEN** the provider popover header, quick links (`/pulls`, `/issues`, `/settings`), and Repository → Remotes host labels display `git.example.com:3000` and preserve `:3000` in every opened link
