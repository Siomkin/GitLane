//! Establishing a host SSH session for `commands/remote.rs`: resolves saved
//! key and launch configuration, binds askpass prompts, ensures the matching
//! agent is installed, and orders `remote-session-changed` announcements.

use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

use super::app_data;
use crate::commands::CommandError;
use crate::git::types::{
    RemoteProgress, RemoteProgressStage, RemoteSessionEvent, RemoteSessionState, SshPromptEvent,
};
use crate::remote::announced::Announced;
use crate::remote::askpass::{self, SshPrompts};
use crate::remote::bootstrap::LaunchConfig;
use crate::remote::connect::connect_with_launch;
use crate::remote::install::{self, Step};
use crate::remote::locator::Locator;
use crate::remote::session::Session;
use crate::remote::{connections, forward};

/// Whether [`connect_to`] reports the attempt as `remote-session-changed`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Announce {
    Silent,
    Announce,
}

/// Optional unsaved form overrides used by `test_ssh_connection`. When
/// `launch` is `Some`, it is used verbatim instead of falling back to the
/// saved connection's `env`/`init_command`.
#[derive(Default)]
pub(super) struct LaunchOverrides {
    pub(super) identity_file: Option<String>,
    pub(super) launch: Option<LaunchConfig>,
}

pub(super) fn emit_state<R: Runtime>(
    app: &AppHandle<R>,
    origin: &str,
    state: RemoteSessionState,
    progress: Option<RemoteProgress>,
    error: Option<CommandError>,
) {
    crate::events::emit(
        app,
        crate::events::REMOTE_SESSION_CHANGED,
        RemoteSessionEvent {
            origin: origin.to_string(),
            state,
            progress,
            error,
        },
    );
}

/// Connect to `locator`'s host (installing the agent if needed).
/// [`Announce::Announce`] reports install progress and the session's end as
/// `remote-session-changed`; a test connection reports neither, so it never
/// changes what a live tab on the same host shows.
pub(super) fn connect_to<R: Runtime>(
    app: &AppHandle<R>,
    locator: &Locator,
    overrides: LaunchOverrides,
    announce: Announce,
) -> Result<Session, CommandError> {
    let origin = locator.origin();
    let data = app_data(app)?;
    let cache = data.join("remote-agents");
    let ssh_args = connections::key_args(&data, &origin, overrides.identity_file)
        .map_err(CommandError::internal)?;
    let launch = match overrides.launch {
        Some(launch) => launch,
        None => connections::launch_config(&data, &origin).map_err(CommandError::internal)?,
    };
    let progress = {
        let app = app.clone();
        let origin = origin.clone();
        move |step: Step| {
            if announce == Announce::Silent {
                return;
            }
            let (stage, percent) = match step {
                Step::Downloading(p) => (RemoteProgressStage::Downloading, p),
                Step::Uploading(p) => (RemoteProgressStage::Uploading, p),
            };
            let progress = RemoteProgress { stage, percent };
            emit_state(
                &app,
                &origin,
                RemoteSessionState::Installing,
                Some(progress),
                None,
            );
        }
    };
    // Questions `ssh` asks during this attempt (probe, upload, session) come
    // to the user as `ssh-prompt`; the lease ends with the attempt.
    let ask: askpass::Ask = {
        let app = app.clone();
        let origin = origin.clone();
        Arc::new(move |prompt: &str, kind| {
            app.state::<SshPrompts>().ask(
                |id| SshPromptEvent {
                    id,
                    origin: origin.clone(),
                    prompt: prompt.to_string(),
                    kind,
                },
                |event| crate::events::emit(&app, crate::events::SSH_PROMPT, event.clone()),
            )
        })
    };
    let replay_named = askpass::named_prompts_are_marked();
    let _askpass =
        askpass::start(&origin, ask, ssh_args, replay_named).map_err(CommandError::internal)?;
    install::ensure_installed(locator, &cache, &progress)?;

    let on_event = {
        let app = app.clone();
        let locator = locator.clone();
        Arc::new(move |name: &str, payload: Value| {
            if let Some((name, payload)) = forward::to_webview_event(name, payload, &locator) {
                crate::events::emit(&app, name, payload);
            }
        })
    };
    let attempt = ANNOUNCED.attempt();
    let ended = {
        let app = app.clone();
        let origin = origin.clone();
        move || {
            ANNOUNCED.ended(&origin, attempt, || {
                emit_state(&app, &origin, RemoteSessionState::Disconnected, None, None);
            });
        }
    };
    let on_close: Box<dyn FnOnce() + Send> = if announce == Announce::Announce {
        Box::new(ended.clone())
    } else {
        Box::new(|| {})
    };
    let session =
        connect_with_launch(locator, &launch, on_event, on_close).map(|(session, _)| session)?;
    if announce == Announce::Announce {
        ANNOUNCED.connected(&origin, attempt, || {
            emit_state(app, &origin, RemoteSessionState::Connected, None, None);
        });
        // A session that ended before it was marked connected had its end
        // ignored; announce it now.
        if !session.is_alive() {
            ended();
        }
    }
    Ok(session)
}

/// Which connect attempt each host's announced `Connected` belongs to.
static ANNOUNCED: Announced = Announced::new();
