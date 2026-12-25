use super::super::agents::{
    AgentEntry, config_path_in, defaults, load_in, reset_to_defaults_in, save_in,
};
use super::super::defaults::*;
use super::super::messages::{
    load_messages_in, messages_config_path_in, reset_messages_to_defaults_in, save_messages_in,
    valid_messages,
};
use super::super::*;
use crate::test_support::PrivateTempDir;
use std::fs;

#[test]
fn enabled_ai_actions_need_a_title_and_prompt() {
    let mut messages = CommitAgentMessages::default();
    messages.ai_actions[0].title = "  ".into();
    assert!(!valid_messages(&messages));
    messages.ai_actions[0].title = "Short description".into();
    messages.ai_actions[0].enabled = false;
    messages.ai_actions[0].instruction = String::new();
    assert!(valid_messages(&messages));
}

#[test]
fn the_frontend_default_copies_match_these_byte_for_byte() {
    // `src/store/commitAgentMessages.ts` repeats these defaults so the
    // actions work before the first backend load lands. Migration matches
    // saved text by exact equality, so a copy that drifts would leave the
    // user staring at wording the backend can never recognise or migrate.
    let ts = include_str!("../../../../src/store/commitAgentMessages.ts");
    for (name, value) in [
        ("draftInstruction", DEFAULT_DRAFT_INSTRUCTION),
        ("commitInstruction", DEFAULT_COMMIT_INSTRUCTION),
        ("descriptionInstruction", DEFAULT_DESCRIPTION_INSTRUCTION),
        ("short", DEFAULT_AI_ACTION_SHORT),
        ("full", DEFAULT_AI_ACTION_FULL),
        ("impl", DEFAULT_AI_ACTION_IMPL),
        ("release", DEFAULT_AI_ACTION_RELEASE),
        ("review", DEFAULT_AI_ACTION_REVIEW),
        ("test", DEFAULT_AI_ACTION_TEST),
        ("Short description", DEFAULT_AI_ACTION_SHORT_TITLE),
        ("Full description", DEFAULT_AI_ACTION_FULL_TITLE),
        ("Implementation comment", DEFAULT_AI_ACTION_IMPL_TITLE),
        ("Release notes", DEFAULT_AI_ACTION_RELEASE_TITLE),
        ("Review & risk", DEFAULT_AI_ACTION_REVIEW_TITLE),
        ("Test plan", DEFAULT_AI_ACTION_TEST_TITLE),
    ] {
        assert!(
            ts.contains(value),
            "{name} in commitAgentMessages.ts has drifted from the Rust default",
        );
    }
}

#[test]
fn commit_agent_messages_reject_blank_instructions() {
    let messages = CommitAgentMessages {
        draft_instruction: "  ".into(),
        ..CommitAgentMessages::default()
    };
    assert!(!valid_messages(&messages));
}

#[test]
fn defaults_lists_four_builtin_agents() {
    let d = defaults();
    let ids: Vec<&str> = d.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "claude",
            "codex",
            "claude-opus-4-8-medium",
            "codex-gpt-5-6-sol-light"
        ]
    );
    let commands: Vec<&str> = d.iter().map(|a| a.command.as_str()).collect();
    assert_eq!(
        commands,
        [
            "claude",
            "codex",
            "claude --model claude-opus-4-8 --effort medium",
            "codex --model gpt-5.6-sol -c 'model_reasoning_effort=\"low\"'"
        ]
    );
    let enabled: Vec<bool> = d.iter().map(|a| a.enabled).collect();
    assert_eq!(enabled, [true, true, false, false]);
    assert!(d.iter().all(|a| !a.description.is_empty()));
}

#[test]
fn entry_round_trip_drops_available() {
    let entry = AgentEntry {
        id: "x".into(),
        name: "X".into(),
        command: "ls".into(),
        description: "desc".into(),
        enabled: false,
    };
    // Forward: entry → agent recomputes available from `command`.
    let agent = TerminalAgent::from(&entry);
    assert_eq!(agent.id, "x");
    assert!(!agent.enabled);
    assert!(agent.available, "`ls` should be probed available");

    // Reverse: agent → entry must not carry `available` (it's not a field).
    let back = AgentEntry::from(&agent);
    assert_eq!(back.id, "x");
    assert_eq!(back.command, "ls");
    assert!(!back.enabled);
}

fn agent(id: &str) -> TerminalAgent {
    TerminalAgent {
        id: id.to_string(),
        name: id.to_string(),
        command: id.to_string(),
        description: String::new(),
        enabled: true,
        available: true,
    }
}

#[test]
fn save_then_load_round_trips_the_agent_list() {
    let dir = PrivateTempDir::new("round-trip");

    save_in(dir.path(), &[agent("claude"), agent("codex")]).unwrap();
    let loaded = load_in(dir.path());

    let ids: Vec<&str> = loaded.iter().map(|a| a.id.as_str()).collect();
    assert!(ids.contains(&"claude") && ids.contains(&"codex"));
}

#[test]
fn a_corrupt_agent_config_falls_back_to_defaults_rather_than_panicking() {
    let dir = PrivateTempDir::new("corrupt");
    fs::write(config_path_in(dir.path()), "{not json").unwrap();

    let loaded = load_in(dir.path());

    // The toolbar must always render, so a corrupt file seeds defaults.
    assert!(!loaded.is_empty());
}

#[test]
fn reset_to_defaults_overwrites_a_customised_agent_list() {
    let dir = PrivateTempDir::new("reset");
    save_in(dir.path(), &[agent("hand-written")]).unwrap();

    let after = reset_to_defaults_in(dir.path()).unwrap();

    assert!(after.iter().all(|a| a.id != "hand-written"));
    assert_eq!(load_in(dir.path()).len(), after.len());
}

#[test]
fn messages_round_trip_and_reset_restores_the_shipped_defaults() {
    let dir = PrivateTempDir::new("messages");
    let messages = CommitAgentMessages {
        draft_instruction: "my own draft instruction".to_string(),
        ..Default::default()
    };

    save_messages_in(dir.path(), &messages).unwrap();
    assert_eq!(
        load_messages_in(dir.path()).draft_instruction,
        "my own draft instruction"
    );

    let after = reset_messages_to_defaults_in(dir.path()).unwrap();

    assert_eq!(after.draft_instruction, DEFAULT_DRAFT_INSTRUCTION);
    assert_eq!(
        load_messages_in(dir.path()).draft_instruction,
        DEFAULT_DRAFT_INSTRUCTION
    );
}

#[test]
fn a_blank_instruction_is_rejected_and_leaves_the_saved_messages_alone() {
    let dir = PrivateTempDir::new("blank");
    save_messages_in(dir.path(), &CommitAgentMessages::default()).unwrap();
    let blank = CommitAgentMessages {
        commit_instruction: "   ".to_string(),
        ..Default::default()
    };

    let err = save_messages_in(dir.path(), &blank).unwrap_err();

    assert!(err.contains("required"));
    assert_eq!(
        load_messages_in(dir.path()).commit_instruction,
        DEFAULT_COMMIT_INSTRUCTION,
        "the rejected write must not have touched the file"
    );
}

#[test]
fn corrupt_messages_fall_back_to_the_shipped_defaults() {
    let dir = PrivateTempDir::new("bad-messages");
    fs::write(messages_config_path_in(dir.path()), "{not json").unwrap();

    assert_eq!(
        load_messages_in(dir.path()).draft_instruction,
        DEFAULT_DRAFT_INSTRUCTION
    );
}
