//! Built-in external editor presets and macOS `.app` bundle CLI fallbacks.

use super::EditorEntry;

/// Built-in preset metadata: stable id, display name, default command template,
/// and platform standard install fallback paths.
pub(super) struct BuiltinPreset {
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    pub(super) command: &'static str,
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    pub(super) program: &'static str,
    #[cfg(not(windows))]
    pub(super) macos_fallbacks: &'static [&'static str],
    #[cfg(target_os = "windows")]
    pub(super) windows_fallbacks: &'static [&'static str],
}

pub(super) const BUILTIN_PRESETS: &[BuiltinPreset] = &[
    BuiltinPreset {
        id: "vscode",
        name: "VS Code",
        #[cfg(target_os = "windows")]
        command: "Code.exe --goto {file}:{line}",
        #[cfg(not(target_os = "windows"))]
        command: "code --goto {file}:{line}",
        #[cfg(target_os = "macos")]
        program: "code",
        #[cfg(target_os = "windows")]
        program: "Code.exe",
        #[cfg(not(windows))]
        macos_fallbacks: &[
            "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
            "~/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
        ],
        #[cfg(target_os = "windows")]
        windows_fallbacks: &[
            r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe",
            r"%ProgramFiles%\Microsoft VS Code\Code.exe",
        ],
    },
    BuiltinPreset {
        id: "cursor",
        name: "Cursor",
        #[cfg(target_os = "windows")]
        command: "Cursor.exe --goto {file}:{line}",
        #[cfg(not(target_os = "windows"))]
        command: "cursor --goto {file}:{line}",
        #[cfg(target_os = "macos")]
        program: "cursor",
        #[cfg(target_os = "windows")]
        program: "Cursor.exe",
        #[cfg(not(windows))]
        macos_fallbacks: &[
            "/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
            "~/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
        ],
        #[cfg(target_os = "windows")]
        windows_fallbacks: &[
            r"%LOCALAPPDATA%\Programs\cursor\Cursor.exe",
            r"%ProgramFiles%\cursor\Cursor.exe",
        ],
    },
    BuiltinPreset {
        id: "zed",
        name: "Zed",
        command: "zed {file}:{line}",
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        program: "zed",
        #[cfg(not(windows))]
        macos_fallbacks: &[
            "/Applications/Zed.app/Contents/MacOS/cli",
            "~/Applications/Zed.app/Contents/MacOS/cli",
        ],
        #[cfg(target_os = "windows")]
        windows_fallbacks: &[r"%LOCALAPPDATA%\Programs\Zed\Zed.exe"],
    },
    BuiltinPreset {
        id: "sublime",
        name: "Sublime Text",
        command: "subl {file}:{line}",
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        program: "subl",
        #[cfg(not(windows))]
        macos_fallbacks: &[
            "/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl",
            "~/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl",
        ],
        #[cfg(target_os = "windows")]
        windows_fallbacks: &[
            r"%ProgramFiles%\Sublime Text\subl.exe",
            r"%ProgramFiles%\Sublime Text 3\subl.exe",
        ],
    },
    BuiltinPreset {
        id: "intellij",
        name: "IntelliJ IDEA",
        #[cfg(target_os = "windows")]
        command: "idea64.exe --line {line} {file}",
        #[cfg(not(target_os = "windows"))]
        command: "idea --line {line} {file}",
        #[cfg(target_os = "macos")]
        program: "idea",
        #[cfg(target_os = "windows")]
        program: "idea64.exe",
        #[cfg(not(windows))]
        macos_fallbacks: &[
            "/Applications/IntelliJ IDEA.app/Contents/MacOS/idea",
            "~/Applications/IntelliJ IDEA.app/Contents/MacOS/idea",
            "/Applications/IntelliJ IDEA CE.app/Contents/MacOS/idea",
            "~/Applications/IntelliJ IDEA CE.app/Contents/MacOS/idea",
        ],
        #[cfg(target_os = "windows")]
        windows_fallbacks: &[],
    },
];

pub(super) fn defaults() -> Vec<EditorEntry> {
    BUILTIN_PRESETS
        .iter()
        .map(|preset| EditorEntry {
            id: preset.id.to_owned(),
            name: preset.name.to_owned(),
            command: preset.command.to_owned(),
            enabled: true,
            builtin: true,
        })
        .collect()
}

/// Known platform install fallback paths for a preset program name.
/// Empty on Linux/other hosts.
pub fn fallback_paths_for_program(program: &str) -> &'static [&'static str] {
    #[cfg(target_os = "macos")]
    {
        BUILTIN_PRESETS
            .iter()
            .find(|preset| preset.program == program)
            .map_or(&[], |preset| preset.macos_fallbacks)
    }
    #[cfg(target_os = "windows")]
    {
        BUILTIN_PRESETS
            .iter()
            .find(|preset| preset.program.eq_ignore_ascii_case(program))
            .map_or(&[], |preset| preset.windows_fallbacks)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = program;
        &[]
    }
}

/// True when `bundle_name` (e.g. `"Cursor.app"`) matches a `.app` bundle
/// referenced by any built-in macOS preset fallback (case-insensitive).
#[cfg(not(windows))]
pub(super) fn is_builtin_macos_app_bundle(bundle_name: &str) -> bool {
    BUILTIN_PRESETS.iter().any(|preset| {
        preset.macos_fallbacks.iter().any(|fallback| {
            super::probe::macos_app_bundle_name(std::path::Path::new(fallback))
                .is_some_and(|preset_bundle| preset_bundle.eq_ignore_ascii_case(bundle_name))
        })
    })
}
