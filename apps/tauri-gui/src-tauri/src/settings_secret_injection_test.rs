//! `inject_settings_secrets` — the native keyring→settings injection path.
//! Slot keys must follow the browser-safe contract in
//! `settings-redaction.ts` (`customSlotCredentialKey`); these tests pin the
//! mapping, blank-slot-only injection, and the default-slot legacy ride.
//! Only the memory backend is exercised: never touch the OS keychain in tests.

use super::settings_secrets::{
    custom_slot_credential_key, inject_settings_secrets, keyed_provider_credential_key,
    SETTINGS_SECRET_FIELDS,
};
use crate::credentials::CredentialStore;

#[test]
fn secret_fields_and_derived_keys_match_the_contract() {
    let contract: serde_json::Value =
        serde_json::from_str(include_str!("../../../../contracts/settings-secrets.json"))
            .expect("contract parses");
    let text = |value: &serde_json::Value| value.as_str().expect("string").to_owned();
    let fields: Vec<String> = contract["fields"]
        .as_array()
        .expect("fields")
        .iter()
        .map(text)
        .collect();
    assert_eq!(fields, SETTINGS_SECRET_FIELDS);
    for case in contract["customSlotKeys"].as_array().expect("slots") {
        assert_eq!(
            custom_slot_credential_key(&text(&case["slotId"])),
            text(&case["key"])
        );
    }
    for case in contract["keyedProviderKeys"].as_array().expect("providers") {
        assert_eq!(
            keyed_provider_credential_key(&text(&case["providerId"])),
            text(&case["key"])
        );
    }
}

#[test]
fn slot_credential_keys_follow_the_browser_safe_contract() {
    assert_eq!(
        custom_slot_credential_key("default"),
        "customProviderApiKey"
    );
    assert_eq!(custom_slot_credential_key(""), "customProviderApiKey");
    assert_eq!(
        custom_slot_credential_key("eden"),
        "customProvider:eden:apiKey"
    );
}

#[test]
fn injects_blank_slot_keys_from_the_credential_store() {
    let store = CredentialStore::memory_only();
    store
        .set("customProvider:eden:apiKey", "sk-slot-synthetic")
        .expect("set");
    store
        .set("customProviderApiKey", "sk-legacy-synthetic")
        .expect("set");

    let params = serde_json::json!({
        "settings": {
            "customProviderApiKey": "",
            "customProviders": [
                { "id": "default", "name": "Custom", "baseUrl": "https://a", "apiKey": "" },
                { "id": "eden", "name": "Eden", "baseUrl": "https://b", "apiKey": "" }
            ]
        }
    });
    let injected = inject_settings_secrets("updateSettings", Some(params), &store);
    let settings = injected.get("settings").expect("settings object");
    assert_eq!(
        settings
            .get("customProviderApiKey")
            .and_then(|v| v.as_str()),
        Some("sk-legacy-synthetic")
    );
    let slots = settings
        .get("customProviders")
        .and_then(|v| v.as_array())
        .expect("slots array");
    assert_eq!(
        slots[0].get("apiKey").and_then(|v| v.as_str()),
        Some("sk-legacy-synthetic"),
        "default slot rides the legacy top-level credential"
    );
    assert_eq!(
        slots[1].get("apiKey").and_then(|v| v.as_str()),
        Some("sk-slot-synthetic")
    );
}

#[test]
fn never_overwrites_a_render_typed_slot_key() {
    let store = CredentialStore::memory_only();
    store
        .set("customProvider:eden:apiKey", "sk-stale-synthetic")
        .expect("set");

    let params = serde_json::json!({
        "settings": {
            "customProviders": [
                { "id": "eden", "name": "Eden", "baseUrl": "https://b", "apiKey": "sk-typed-synthetic" }
            ]
        }
    });
    let injected = inject_settings_secrets("updateSettings", Some(params), &store);
    let slot = injected
        .get("settings")
        .and_then(|s| s.get("customProviders"))
        .and_then(|v| v.as_array())
        .and_then(|slots| slots.first())
        .expect("slot");
    assert_eq!(
        slot.get("apiKey").and_then(|v| v.as_str()),
        Some("sk-typed-synthetic")
    );
}

#[test]
fn non_settings_methods_keep_their_params_byte_for_byte() {
    let store = CredentialStore::memory_only();
    store.set("openAiApiKey", "sk-synthetic").expect("set");
    let params = serde_json::json!({ "settings": { "openAiApiKey": "" } });
    let injected = inject_settings_secrets("setModel", Some(params.clone()), &store);
    assert_eq!(injected, params, "unrelated methods are untouched");
}

#[test]
fn injects_blank_catalog_provider_keys_and_keeps_typed_ones() {
    assert_eq!(keyed_provider_credential_key("zai"), "providerApiKey:zai");
    let store = CredentialStore::memory_only();
    store
        .set("providerApiKey:zai", "zk-synthetic")
        .expect("set");
    store
        .set("providerApiKey:cerebras", "csk-stored")
        .expect("set");

    let params = serde_json::json!({
        "settings": {
            "providerApiKeys": { "zai": "", "cerebras": "csk-typed", "nebius": "" }
        }
    });
    let injected = inject_settings_secrets("updateSettings", Some(params), &store);
    let keys = injected
        .pointer("/settings/providerApiKeys")
        .and_then(|v| v.as_object())
        .expect("providerApiKeys object");
    assert_eq!(
        keys.get("zai").and_then(|v| v.as_str()),
        Some("zk-synthetic")
    );
    assert_eq!(
        keys.get("cerebras").and_then(|v| v.as_str()),
        Some("csk-typed"),
        "a key typed in the same call wins"
    );
    assert_eq!(
        keys.get("nebius").and_then(|v| v.as_str()),
        Some(""),
        "no stored key leaves the entry blank"
    );
}

fn store_with_patch_secrets() -> CredentialStore {
    let store = CredentialStore::memory_only();
    for (key, secret) in [
        ("openAiApiKey", "sk-field-synthetic"),
        ("providerApiKey:cerebras", "sk-keyed-synthetic"),
        ("customProvider:eden:apiKey", "sk-slot-synthetic"),
        ("customProviderApiKey", "sk-default-synthetic"),
    ] {
        store.set(key, secret).expect("set");
    }
    store
}

fn patched(patch: serde_json::Value) -> serde_json::Value {
    let params = serde_json::json!({ "patch": patch, "workspaceRoot": "/w" });
    let injected =
        inject_settings_secrets("patchSettings", Some(params), &store_with_patch_secrets());
    assert_eq!(injected["workspaceRoot"], "/w");
    injected["patch"].clone()
}

#[test]
fn a_patch_gets_the_stored_secret_for_each_blank_it_names() {
    let patch = patched(serde_json::json!({
        "openAiApiKey": "",
        "customProviderApiKey": "",
        "providerApiKeys": { "cerebras": "" },
        "customProviders": {
            "eden": { "apiKey": "" },
            "default": { "apiKey": "", "name": "Mine" }
        }
    }));
    assert_eq!(patch["openAiApiKey"], "sk-field-synthetic");
    assert_eq!(patch["customProviderApiKey"], "sk-default-synthetic");
    assert_eq!(patch["providerApiKeys"]["cerebras"], "sk-keyed-synthetic");
    assert_eq!(
        patch["customProviders"]["eden"]["apiKey"],
        "sk-slot-synthetic"
    );
    assert_eq!(
        patch["customProviders"]["default"],
        serde_json::json!({ "apiKey": "sk-default-synthetic", "name": "Mine" })
    );
}

#[test]
fn a_patch_keeps_removals_typed_keys_unknown_blanks_and_names_nothing_new() {
    let original = serde_json::json!({
        "openAiApiKey": null,
        "anthropicApiKey": "",
        "exaApiKey": "typed",
        "providerApiKeys": { "cerebras": null, "nobody": "" },
        "customProviders": { "eden": null, "other": { "name": "Other" } },
        "theme": "dark"
    });
    assert_eq!(patched(original.clone()), original);
}

#[test]
fn a_patch_without_secrets_gains_no_field() {
    let original = serde_json::json!({ "maxTokens": 100 });
    assert_eq!(patched(original.clone()), original);
}
