//! The macOS app menu's Quit item. Not the predefined one: that terminates
//! without a window close request, so the unsaved-draft prompt would never run.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::menu::{AboutMetadataBuilder, MenuBuilder, MenuItem, MenuItemBuilder, SubmenuBuilder};
use tauri::{App, AppHandle, Listener, Manager, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Emitted by the frontend's close handler (`acknowledgeCloseRequest`).
const CLOSE_REQUEST_SEEN: &str = "close-request-seen";
/// Long enough that a merely busy webview isn't called hung: forcing quit loses a draft.
const RESPONSE_WAIT: Duration = Duration::from_secs(5);

static AWAITING_RESPONSE: AtomicBool = AtomicBool::new(false);

/// Install the macOS app menu (enriched "About GitLane", Services/Hide/Quit,
/// Edit, and Window). Windows/Linux use our frameless custom chrome.
pub fn install_app_menu(app: &App) -> tauri::Result<()> {
    let about = AboutMetadataBuilder::new()
        .name(Some("GitLane"))
        // macOS renders "Version <version> (<short_version>)". Tauri sets
        // CFBundleVersion == CFBundleShortVersionString, so passing both
        // would read "0.1.0 (0.1.0)". Blank short_version to drop the
        // redundant parenthetical build and show "Version 0.1.0" once.
        .version(Some(env!("CARGO_PKG_VERSION")))
        .short_version(Some(""))
        .authors(Some(vec!["Alexander Siomkin".to_string()]))
        .comments(Some("Visual git client"))
        .copyright(Some("© 2026 Alexander Siomkin"))
        .website(Some("https://gitlane.space"))
        .website_label(Some("gitlane.space"))
        .license(Some("GPL-3.0-or-later"))
        .build();

    let install_cli = build_install_cli_item(app)?;
    let quit = build_quit_item(app)?;
    let app_menu = SubmenuBuilder::new(app, "GitLane")
        .about(Some(about))
        .separator()
        .item(&install_cli)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&quit)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .separator()
        .close_window()
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &edit_menu, &window_menu])
        .build()?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == "install-cli" {
            handle_install_cli_menu(app);
            return;
        }
        if event.id() != "quit" {
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            return app.exit(0);
        };
        // A prompt on a minimized window would look like Quit did nothing.
        let _ = window.unminimize();
        offer_force_quit_if_unanswered(app);
        if window.close().is_err() {
            app.exit(0);
        }
    });
    Ok(())
}

fn build_install_cli_item(app: &App) -> tauri::Result<MenuItem<Wry>> {
    let cmd = crate::cli_launcher::shim::LauncherProfile::current().unix_command_name();
    MenuItemBuilder::with_id(
        "install-cli",
        format!("Install \"{cmd}\" Command Line Tool…"),
    )
    .build(app)
}

/// Build the Quit item (routed through the main window's close path).
fn build_quit_item(app: &App) -> tauri::Result<MenuItem<Wry>> {
    MenuItemBuilder::with_id("quit", "Quit GitLane")
        .accelerator("CmdOrCtrl+Q")
        .build(app)
}

fn handle_install_cli_menu(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || match crate::cli_launcher::install() {
        Ok(status) => {
            crate::events::emit(
                &app,
                crate::events::CLI_LAUNCHER_CHANGED,
                crate::events::CliLauncherChangedEvent {
                    status: status.clone(),
                },
            );
            let mut body = format!("Installed `{}` at:\n{}", status.command, status.path);
            if let Some(hint) = status.path_hint.as_deref() {
                body.push_str("\n\nAdd its directory to your PATH:\n");
                body.push_str(hint);
            }
            app.dialog()
                .message(body)
                .title("Command Line Tool Installed")
                .kind(MessageDialogKind::Info)
                .show(|_| {});
        }
        Err(err) => {
            if let Ok(status) = crate::cli_launcher::status() {
                crate::events::emit(
                    &app,
                    crate::events::CLI_LAUNCHER_CHANGED,
                    crate::events::CliLauncherChangedEvent { status },
                );
            }
            app.dialog()
                .message(err)
                .title("Command Line Tool Installation Failed")
                .kind(MessageDialogKind::Error)
                .show(|_| {});
        }
    });
}

/// The close request is answered in the webview, so a hung one would make Quit
/// do nothing. Off the main thread, so the wait can't freeze the menu.
fn offer_force_quit_if_unanswered(app: &AppHandle) {
    if AWAITING_RESPONSE.swap(true, Ordering::SeqCst) {
        return;
    }
    let seen = Arc::new(AtomicBool::new(false));
    let seen_by_listener = Arc::clone(&seen);
    let listener = app.once(CLOSE_REQUEST_SEEN, move |_| {
        seen_by_listener.store(true, Ordering::SeqCst);
    });
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(RESPONSE_WAIT);
        AWAITING_RESPONSE.store(false, Ordering::SeqCst);
        if seen.load(Ordering::SeqCst) {
            return;
        }
        app.unlisten(listener);
        let quitting = app.clone();
        app.dialog()
            .message("GitLane isn't responding. Force quit? Unsaved edits will be lost.")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Force Quit".into(),
                "Keep Waiting".into(),
            ))
            .show(move |force| {
                if force {
                    quitting.exit(0);
                }
            });
    });
}
