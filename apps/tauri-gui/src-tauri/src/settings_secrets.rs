//! Keyring secrets injected into settings payloads.

use crate::credentials;

/// Secret settings fields owned by the OS credential store
/// (`contracts/settings-secrets.json`, the runtime's `API_KEY_FIELDS`). The
/// runtime never persists these (it redacts them), so the native layer is the
/// only writer.
pub(crate) const SETTINGS_SECRET_FIELDS: [&str; 15] = [
    "providerApiKey",
    "anthropicApiKey",
    "openRouterApiKey",
    "openAiApiKey",
    "azureApiKey",
    "geminiApiKey",
    "deepSeekApiKey",
    "mistralApiKey",
    "xAiApiKey",
    "groqApiKey",
    "togetherApiKey",
    "fireworksApiKey",
    "customProviderApiKey",
    "exaApiKey",
    "braveApiKey",
];

fn is_blank(value: Option<&serde_json::Value>) -> bool {
    match value {
        None | Some(serde_json::Value::Null) => true,
        Some(serde_json::Value::String(text)) => text.is_empty(),
        Some(_) => false,
    }
}

/// Per-slot credential keys follow the browser-safe contract in
/// `settings-redaction.ts` (`customSlotCredentialKey`): the default slot rides
/// the legacy top-level field, extra `custom:<id>` slots get a flat
/// `customProvider:<id>:apiKey` credential key. Do not fork the naming here.
pub(crate) fn custom_slot_credential_key(slot_id: &str) -> String {
    let slot_id = slot_id.trim();
    if slot_id.is_empty() || slot_id == "default" {
        return "customProviderApiKey".to_owned();
    }
    format!("customProvider:{slot_id}:apiKey")
}

/// Credential key of a catalog provider's API key (`providerApiKeys[id]`).
/// Mirrors `keyedProviderCredentialKey` in `settings-redaction.ts`.
pub(crate) fn keyed_provider_credential_key(provider_id: &str) -> String {
    format!("providerApiKey:{}", provider_id.trim())
}

/// Inject keyring secrets into an `updateSettings` or `patchSettings` payload so
/// the tokens travel only over the native authenticated transport and never
/// through the webview. A non-empty value in the same call wins (a key the user
/// typed is honored).
pub(crate) fn inject_settings_secrets(
    method: &str,
    params: Option<serde_json::Value>,
    credentials: &credentials::CredentialStore,
) -> serde_json::Value {
    let mut params = params.unwrap_or_else(|| serde_json::Value::Object(Default::default()));
    let (key, fill): (&str, FillSecrets) = match method {
        "updateSettings" => ("settings", fill_settings),
        "patchSettings" => ("patch", fill_patch),
        _ => return params,
    };
    if let Some(object) = params.get_mut(key).and_then(|value| value.as_object_mut()) {
        fill(object, credentials);
    }
    params
}

type JsonObject = serde_json::Map<String, serde_json::Value>;
type FillSecrets = fn(&mut JsonObject, &credentials::CredentialStore);

/// The stored secret under `key`, when the store has one and answers.
fn stored(credentials: &credentials::CredentialStore, key: &str) -> Option<serde_json::Value> {
    let secret = credentials.get(key).ok().flatten()?;
    Some(serde_json::Value::String(secret))
}

/// A whole settings object: every blank or missing secret field gets the keyring value.
fn fill_settings(settings: &mut JsonObject, credentials: &credentials::CredentialStore) {
    for field in SETTINGS_SECRET_FIELDS {
        if is_blank(settings.get(field)) {
            if let Some(secret) = stored(credentials, field) {
                settings.insert(field.to_owned(), secret);
            }
        }
    }
    if let Some(slots) = settings
        .get_mut("customProviders")
        .and_then(|value| value.as_array_mut())
    {
        for slot in slots.iter_mut().filter_map(|slot| slot.as_object_mut()) {
            let Some(slot_id) = slot.get("id").and_then(|value| value.as_str()) else {
                continue;
            };
            let key = custom_slot_credential_key(slot_id);
            // The default slot's secret rides the legacy top-level field above.
            if is_blank(slot.get("apiKey")) {
                if let Some(secret) = stored(credentials, &key) {
                    slot.insert("apiKey".to_owned(), secret);
                }
            }
        }
    }
    // Catalog providers: the runtime keeps their ids (values redacted)
    // in `providerApiKeys`; fill each blank entry from the keyring.
    if let Some(keys) = settings
        .get_mut("providerApiKeys")
        .and_then(|value| value.as_object_mut())
    {
        for (provider_id, value) in keys.iter_mut() {
            if is_blank(Some(value)) {
                let key = keyed_provider_credential_key(provider_id);
                if let Some(secret) = stored(credentials, &key) {
                    *value = secret;
                }
            }
        }
    }
}

/// Replaces a blank string by the stored secret. `null` (remove) and a typed key
/// stay, and so does a blank the store knows nothing about: the runtime keeps its own.
fn fill_blank(
    value: &mut serde_json::Value,
    credentials: &credentials::CredentialStore,
    key: &str,
) {
    if value.as_str() == Some("") {
        if let Some(secret) = stored(credentials, key) {
            *value = secret;
        }
    }
}

/// A patch (`settings-patch.ts`): only what it names is filled, nothing is added.
fn fill_patch(patch: &mut JsonObject, credentials: &credentials::CredentialStore) {
    for field in SETTINGS_SECRET_FIELDS {
        if let Some(value) = patch.get_mut(field) {
            fill_blank(value, credentials, field);
        }
    }
    if let Some(keys) = patch
        .get_mut("providerApiKeys")
        .and_then(|value| value.as_object_mut())
    {
        for (provider_id, value) in keys.iter_mut() {
            fill_blank(
                value,
                credentials,
                &keyed_provider_credential_key(provider_id),
            );
        }
    }
    if let Some(slots) = patch
        .get_mut("customProviders")
        .and_then(|value| value.as_object_mut())
    {
        for (slot_id, fields) in slots.iter_mut() {
            if let Some(value) = fields.get_mut("apiKey") {
                fill_blank(value, credentials, &custom_slot_credential_key(slot_id));
            }
        }
    }
}
