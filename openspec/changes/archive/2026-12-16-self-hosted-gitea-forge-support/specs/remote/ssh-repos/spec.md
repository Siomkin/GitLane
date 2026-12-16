# Spec Delta

## MODIFIED Requirements

### Requirement: The hosting provider is shown for a remote repository

A remote repository SHALL show which provider its remote is hosted on, with a link to the repository there, read from the server's remote configuration (including any per-remote forge type and Web URL overrides in `.git/config`, preserving explicit ports and schemes). Its pull-request views SHALL follow the requirement "Pull requests on a remote repository use the server's forge login".

#### Scenario: GitHub origin
- **WHEN** a remote repository's `origin` is a GitHub URL
- **THEN** the toolbar shows GitHub with a link to the repository

#### Scenario: Self-hosted Gitea with custom port on a remote repository
- **WHEN** a remote repository's `origin` is `https://git.example.com:3000/alice/acme-api.git` (or an SSH remote with `remote.origin.gitlaneWebUrl = https://git.example.com:3000`) and `remote.origin.gitlaneForge = gitea`
- **THEN** the SSH toolbar chip shows Gitea and clicking its link opens `https://git.example.com:3000/alice/acme-api` with port `:3000` preserved

### Requirement: Pull requests on a remote repository use the server's forge login

For a GitHub or GitLab remote, a remote repository SHALL offer the same pull-request views and actions as a local one, run on the server through the server's own `gh` or `glab` login. No account, token or account reference from this computer SHALL reach the server, and a write SHALL show beforehand which server login it runs as. For Bitbucket, Cursor Origin, Gitea, or Forgejo, pull-request views SHALL stay disabled with a reason naming the provider.

#### Scenario: GitHub PRs through the server's gh
- **WHEN** a remote repository's `origin` is on github.com and `gh` on the server is logged in there as `octocat`
- **THEN** the PRs tab is enabled, lists the repository's pull requests, and opening one shows its detail, diff, checks and threads

#### Scenario: Merge acts as the server login
- **WHEN** the user merges a pull request in a remote repository
- **THEN** the merge runs on the server as the server's `gh` login, which the merge action shows beforehand, and no GitLane account bound on this computer is used

#### Scenario: Bound desktop account is not forwarded
- **WHEN** a GitHub account is bound to the repository on this computer and the user lists pull requests in a remote repository
- **THEN** the request reaching the server carries no account reference and no token

#### Scenario: Bitbucket remote
- **WHEN** a remote repository's `origin` is on Bitbucket
- **THEN** the PRs tab is disabled with a tooltip saying Bitbucket pull requests are unavailable for remote repositories

#### Scenario: Gitea or Forgejo remote
- **WHEN** a remote repository's `origin` is classified as Gitea or Forgejo
- **THEN** the PRs tab is disabled with a message saying Gitea (or Forgejo) pull requests are unavailable for remote repositories
- **AND** no local OS keychain token is forwarded to the SSH server
