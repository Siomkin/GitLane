//! Built-in external editor presets and macOS `.app` bundle CLI fallbacks.

use super::EditorEntry;

/// Built-in preset metadata: stable id, display name, default command template,
/// expected bare CLI binary name, and macOS `.app` bundle CLI fallback paths.
pub(super) struct BuiltinPreset {
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    pub(super) command: &'static str,
    pub(super) program: &'static str,
    pub(super) macos_fallbacks: &'static [&'static str],
}

pub(super) const BUILTIN_PRESETS: &[BuiltinPreset] = &[
    BuiltinPreset {
        id: "vscode",
        name: "VS Code",
        command: "code --goto {file}:{line}",
        program: "code",
        macos_fallbacks: &[
            "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
            "~/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
        ],
    },
    BuiltinPreset {
        id: "cursor",
        name: "Cursor",
        command: "cursor --goto {file}:{line}",
        program: "cursor",
        macos_fallbacks: &[
            "/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
            "~/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
        ],
    },
    BuiltinPreset {
        id: "zed",
        name: "Zed",
        command: "zed {file}:{line}",
        program: "zed",
        macos_fallbacks: &[
            "/Applications/Zed.app/Contents/MacOS/cli",
            "~/Applications/Zed.app/Contents/MacOS/cli",
        ],
    },
    BuiltinPreset {
        id: "sublime",
        name: "Sublime Text",
        command: "subl {file}:{line}",
        program: "subl",
        macos_fallbacks: &[
            "/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl",
            "~/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl",
        ],
    },
    BuiltinPreset {
        id: "intellij",
        name: "IntelliJ IDEA",
        command: "idea --line {line} {file}",
        program: "idea",
        macos_fallbacks: &[
            "/Applications/IntelliJ IDEA.app/Contents/MacOS/idea",
            "~/Applications/IntelliJ IDEA.app/Contents/MacOS/idea",
            "/Applications/IntelliJ IDEA CE.app/Contents/MacOS/idea",
            "~/Applications/IntelliJ IDEA CE.app/Contents/MacOS/idea",
        ],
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

/// Known macOS `.app` bundle CLI fallback paths for a bare program name
/// (`code`, `cursor`, `zed`, `subl`, `idea`). Empty on non-macOS hosts.
pub fn fallback_paths_for_program(program: &str) -> &'static [&'static str] {
    #[cfg(target_os = "macos")]
    {
        BUILTIN_PRESETS
            .iter()
            .find(|preset| preset.program == program)
            .map_or(&[], |preset| preset.macos_fallbacks)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = program;
        &[]
    }
}
