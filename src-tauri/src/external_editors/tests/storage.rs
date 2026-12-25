use super::super::defaults::defaults;
use super::super::{
    ExternalEditor, config_path_in, find_entry_by_id, load_in, reset_to_defaults_in, save_in,
};
use crate::test_support::PrivateTempDir;
use std::fs;

fn editor(id: &str) -> ExternalEditor {
    ExternalEditor {
        id: id.to_owned(),
        name: format!("Editor {id}"),
        command: format!("{id} {{file}}"),
        enabled: true,
        builtin: false,
        available: true,
        resolved_path: Some(format!("/usr/local/bin/{id}")),
    }
}

#[test]
fn defaults_include_five_builtin_presets() {
    let list = defaults();
    let ids: Vec<&str> = list.iter().map(|e| e.id.as_str()).collect();
    assert_eq!(ids, ["vscode", "cursor", "zed", "sublime", "intellij"]);
    assert!(list.iter().all(|e| e.enabled && e.builtin));
    #[cfg(target_os = "windows")]
    {
        assert_eq!(list[0].command, "Code.exe --goto {file}:{line}");
        assert_eq!(list[1].command, "Cursor.exe --goto {file}:{line}");
        assert_eq!(list[4].command, "idea64.exe --line {line} {file}");
    }
    #[cfg(not(target_os = "windows"))]
    {
        assert_eq!(list[0].command, "code --goto {file}:{line}");
        assert_eq!(list[1].command, "cursor --goto {file}:{line}");
        assert_eq!(list[4].command, "idea --line {line} {file}");
    }
    assert_eq!(list[2].command, "zed {file}:{line}");
    assert_eq!(list[3].command, "subl {file}:{line}");
}

#[test]
fn missing_config_loads_builtin_defaults() {
    let dir = PrivateTempDir::new("missing");
    let loaded = load_in(dir.path());
    let ids: Vec<&str> = loaded.iter().map(|e| e.id.as_str()).collect();
    assert_eq!(ids, ["vscode", "cursor", "zed", "sublime", "intellij"]);
    assert!(!config_path_in(dir.path()).exists());
}

#[test]
fn save_then_load_round_trips_and_never_persists_computed_fields() {
    let dir = PrivateTempDir::new("roundtrip");
    let custom = editor("my-ide");
    save_in(dir.path(), &[custom]).unwrap();

    let raw = fs::read_to_string(config_path_in(dir.path())).unwrap();
    assert!(
        !raw.contains("available"),
        "available must not be persisted: {raw}"
    );
    assert!(
        !raw.contains("resolvedPath"),
        "resolvedPath must not be persisted: {raw}"
    );

    let loaded = load_in(dir.path());
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].id, "my-ide");
    assert_eq!(loaded[0].command, "my-ide {file}");
    assert!(!loaded[0].available);
    assert_eq!(loaded[0].resolved_path, None);
}

#[test]
fn save_creates_missing_parent_directory() {
    let dir = PrivateTempDir::new("nested");
    let nested = dir.path().join("sub/dir");
    save_in(&nested, &[editor("zed")]).unwrap();
    assert!(config_path_in(&nested).exists());
}

#[test]
fn reset_overwrites_customized_list_with_defaults() {
    let dir = PrivateTempDir::new("reset");
    save_in(dir.path(), &[editor("custom")]).unwrap();

    let reset = reset_to_defaults_in(dir.path()).unwrap();
    assert!(reset.iter().all(|e| e.id != "custom"));
    assert_eq!(reset.len(), 5);
    assert_eq!(load_in(dir.path()).len(), 5);
}

#[test]
fn corrupt_json_falls_back_to_defaults_without_panicking() {
    let dir = PrivateTempDir::new("corrupt");
    fs::write(config_path_in(dir.path()), "{broken").unwrap();
    let loaded = load_in(dir.path());
    assert_eq!(loaded.len(), 5);
}

#[test]
fn empty_array_and_unknown_fields_are_tolerated() {
    let dir = PrivateTempDir::new("empty");
    fs::write(config_path_in(dir.path()), "[]").unwrap();
    assert!(load_in(dir.path()).is_empty());

    fs::write(
        config_path_in(dir.path()),
        r#"[{"id":"hx","name":"Helix","command":"hx {file}","future":123}]"#,
    )
    .unwrap();
    let loaded = load_in(dir.path());
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].id, "hx");
    assert!(loaded[0].enabled);
    assert!(!loaded[0].builtin);
}

#[test]
fn external_editor_serializes_camel_case_and_omits_none_resolved_path() {
    let mut ed = editor("hx");
    ed.resolved_path = None;
    let json = serde_json::to_value(&ed).unwrap();
    assert!(json.get("resolvedPath").is_none());
    assert_eq!(json["builtin"], false);
    assert_eq!(json["available"], true);

    ed.resolved_path = Some("/usr/bin/hx".into());
    let json_with_path = serde_json::to_value(&ed).unwrap();
    assert_eq!(json_with_path["resolvedPath"], "/usr/bin/hx");
}

#[test]
fn find_entry_by_id_rejects_missing_and_disabled_editors() {
    let mut entries = defaults();
    let found = find_entry_by_id(&entries, "vscode").unwrap();
    assert_eq!(found.command, entries[0].command);

    entries[0].enabled = false;
    let disabled_err = find_entry_by_id(&entries, "vscode").unwrap_err();
    assert!(disabled_err.contains("disabled"));

    let missing_err = find_entry_by_id(&entries, "nonexistent").unwrap_err();
    assert!(missing_err.contains("not configured"));
}
