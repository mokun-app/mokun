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

/// Inject keyring secrets into an `updateSettings` payload so
/// the tokens travel only over the native authenticated transport and never
/// through the webview. Existing non-empty values win (a user-supplied key in
/// the same call is honored).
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

pub(crate) fn inject_settings_secrets(
    method: &str,
    params: Option<serde_json::Value>,
    credentials: &credentials::CredentialStore,
) -> serde_json::Value {
    let mut params = params.unwrap_or_else(|| serde_json::Value::Object(Default::default()));
    let fields: &[&str] = if method == "updateSettings" {
        &SETTINGS_SECRET_FIELDS
    } else {
        &[]
    };
    if let Some(settings) = params
        .get_mut("settings")
        .and_then(|value| value.as_object_mut())
    {
        for field in fields {
            if is_blank(settings.get(*field)) {
                if let Ok(Some(secret)) = credentials.get(field) {
                    settings.insert((*field).to_owned(), serde_json::Value::String(secret));
                }
            }
        }
        if method == "updateSettings" {
            if let Some(slots) = settings
                .get_mut("customProviders")
                .and_then(|value| value.as_array_mut())
            {
                for slot in slots {
                    let Some(slot_object) = slot.as_object_mut() else {
                        continue;
                    };
                    let Some(slot_id) = slot_object.get("id").and_then(|value| value.as_str())
                    else {
                        continue;
                    };
                    let key = custom_slot_credential_key(slot_id);
                    // The default slot's secret rides the legacy top-level
                    // field above; only blank slots get the keyring value so a
                    // deliberately typed renderer key is never overwritten.
                    if is_blank(slot_object.get("apiKey")) {
                        if let Ok(Some(secret)) = credentials.get(&key) {
                            slot_object
                                .insert("apiKey".to_owned(), serde_json::Value::String(secret));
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
                    if !is_blank(Some(value)) {
                        continue;
                    }
                    let key = keyed_provider_credential_key(provider_id);
                    if let Ok(Some(secret)) = credentials.get(&key) {
                        *value = serde_json::Value::String(secret);
                    }
                }
            }
        }
    }
    params
}
