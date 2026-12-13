import Foundation
import Security
import Synchronization

/// Stores and retrieves sensitive strings (API keys) from the macOS Keychain.
/// Uses the app bundle ID as the Keychain service name so entries are scoped
/// to Mokun and survive app reinstalls (Keychain items persist across installs).
enum KeychainService {
    private static let service = Bundle.main.bundleIdentifier ?? "app.mokun.mac"

    /// All API key field names stored in the Keychain.
    static let apiKeyFields: [String] = [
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
    ]

    static let customSlotKeyPrefix = "customProviderApiKey:"
    /// Catalog provider keys (`providerApiKeys[id]`) — the runtime's `keyedProviderCredentialKey`.
    static let keyedProviderKeyPrefix = "providerApiKey:"

    // MARK: - Read / Write

    /// Returns the Keychain status. Callers MUST check it: a silently dropped
    /// write looks fine for the rest of the process (the in-memory cache still
    /// has the value) and the key is simply gone after the next launch.
    @discardableResult
    static func store(_ value: String, account: String) -> OSStatus {
        let data = value.data(using: .utf8) ?? Data()
        var query = baseQuery(account: account)

        let status: OSStatus
        if SecItemCopyMatching(query as CFDictionary, nil) == errSecSuccess {
            // Item exists — update it
            let attrs: [String: Any] = [kSecValueData as String: data]
            status = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        } else {
            // New item
            query[kSecValueData as String] = data
            status = SecItemAdd(query as CFDictionary, nil)
        }
        if status != errSecSuccess {
            NSLog("[Keychain] write failed for %@ (OSStatus %d)", account, status)
        }
        return status
    }

    static func retrieve(account: String) -> String? {
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data,
              let value = String(data: data, encoding: .utf8)
        else { return nil }
        return value
    }

    static func delete(account: String) {
        let query = baseQuery(account: account)
        SecItemDelete(query as CFDictionary)
    }

    // MARK: - Credential bundle

    /// All API keys live in ONE Keychain item as a JSON map.
    ///
    /// macOS authorises Keychain access per *item*, so the previous layout —
    /// one item per provider — asked for the login password once per configured
    /// provider. With a dozen providers that is a dozen dialogs. One item is
    /// one dialog, and the set of providers no longer changes how often the
    /// user is interrupted.
    ///
    /// (The dialogs reappearing after every rebuild is a *different* cause: an
    /// ad-hoc code signature gives the app a new identity each build, so the
    /// "Always Allow" grant no longer matches. That needs a stable signing
    /// identity, not a code change here.)
    private static let bundleAccount = "mokunCredentialBundle"

    /// Process-lifetime cache. The Keychain itself only prompts once per
    /// process, but this also avoids re-parsing on every settings load.
    /// Mutex satisfies Swift 6 complete concurrency for the mutable cache.
    private static let cachedBundle = Mutex<[String: String]?>(nil)

    /// What reading the bundle item told us. Only `.missing` may be treated as
    /// "no keys stored": a denied or locked Keychain says nothing about what is
    /// in it, and writing back over it would destroy the real bundle.
    enum BundleRead: Equatable {
        case loaded([String: String])
        case missing
        case unavailable
    }

    static func classifyBundleRead(status: OSStatus, json: String?) -> BundleRead {
        switch status {
        case errSecSuccess:
            guard let data = json?.data(using: .utf8),
                  let map = try? JSONDecoder().decode([String: String].self, from: data) else { return .unavailable }
            return .loaded(map)
        case errSecItemNotFound:
            return .missing
        default:
            return .unavailable
        }
    }

    /// The bundle and whether it may be written back. An unreadable bundle is
    /// neither cached nor writable; the next call asks the Keychain again.
    private static func loadBundle() -> (map: [String: String], writable: Bool) {
        if let cached = cachedBundle.withLock({ $0 }) { return (cached, true) }

        var query = baseQuery(account: bundleAccount)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        let json = (result as? Data).flatMap { String(data: $0, encoding: .utf8) }
        switch classifyBundleRead(status: status, json: json) {
        case .loaded(let map):
            cachedBundle.withLock { $0 = map }
            return (map, true)
        case .unavailable:
            NSLog("[Keychain] credential bundle unreadable (OSStatus %d); not caching", status)
            lastWriteError = String(localized: "The Keychain could not be read, so API keys were not changed.")
            return ([:], false)
        case .missing:
            break
        }

        // Takeover of the app's former name, Codiq: its whole bundle, stored under
        // Mokun's own service. Removed before the public launch.
        if let legacy = codiqCredentialBundle(), !legacy.isEmpty {
            writeBundle(legacy)
            cachedBundle.withLock { $0 = legacy }
            return (legacy, true)
        }

        // Migration: read the legacy per-provider items once, then consolidate.
        // The old items are deliberately NOT deleted — a downgrade to a build
        // without the bundle must still find its keys.
        var migrated: [String: String] = [:]
        for field in apiKeyFields {
            if let value = retrieve(account: field), !value.isEmpty {
                migrated[field] = value
            }
        }
        if !migrated.isEmpty { writeBundle(migrated) }
        cachedBundle.withLock { $0 = migrated }
        return (migrated, true)
    }

    /// Last Keychain write failure, for the Settings banner. Cleared on success.
    private static let lastWriteErrorStorage = Mutex<String?>(nil)

    private(set) static var lastWriteError: String? {
        get { lastWriteErrorStorage.withLock { $0 } }
        set { lastWriteErrorStorage.withLock { $0 = newValue } }
    }

    @discardableResult
    private static func writeBundle(_ map: [String: String]) -> Bool {
        guard let data = try? JSONEncoder().encode(map),
              let json = String(data: data, encoding: .utf8)
        else {
            lastWriteError = String(localized: "Could not encode the credential bundle.")
            return false
        }
        let status = store(json, account: bundleAccount)
        guard status == errSecSuccess else {
            // Do NOT update the cache: it would make the rest of the process
            // believe the key was saved, and the failure would only surface as
            // "my API key vanished" after the next launch.
            lastWriteError = Self.describe(status)
            return false
        }
        lastWriteError = nil
        cachedBundle.withLock { $0 = map }
        return true
    }

    private static func describe(_ status: OSStatus) -> String {
        let detail = (SecCopyErrorMessageString(status, nil) as String?).map { ": \($0)" } ?? ""
        let code = Int(status)
        return String(localized: "Keychain write failed (\(code))\(detail). API keys will not survive a restart.")
    }

    // MARK: - Batch helpers

    /// Where a settings dict came from. This is what an empty key field means,
    /// and the two meanings are opposites — getting it wrong in either direction
    /// either makes keys undeletable or wipes them all on the first settings load.
    enum SettingsOrigin {
        /// A snapshot from the runtime. The runtime strips key values before
        /// writing settings to disk (`settings-redaction.ts`), so after a restart
        /// every field reads empty. Empty here means "the runtime does not have
        /// it" — never "the user cleared it".
        case runtimeSnapshot
        /// The settings the user is saving. The editor was populated from the
        /// Keychain, so an empty field here IS a deliberate clear.
        case userEdit
    }

    /// Pure bundle transition — the whole policy of 2-05 in one testable place.
    static func resolveBundle(
        current: [String: String],
        from dict: [String: Any],
        origin: SettingsOrigin
    ) -> [String: String] {
        var next = current
        let flat = flattenCustomSlotKeys(dict)
        for field in secretFields(in: flat) {
            guard let value = flat[field] as? String else { continue }
            if !value.isEmpty {
                next[field] = value
            } else if origin == .userEdit {
                next.removeValue(forKey: field)
            }
        }
        return next
    }

    static func flattenCustomSlotKeys(_ dict: [String: Any]) -> [String: Any] {
        var next = dict
        if let keyed = dict["providerApiKeys"] as? [String: Any] {
            for (id, value) in keyed where !id.isEmpty {
                if let key = value as? String { next["\(keyedProviderKeyPrefix)\(id)"] = key }
            }
        }
        guard let slots = dict["customProviders"] as? [[String: Any]] else { return next }
        for slot in slots {
            guard let id = slot["id"] as? String, !id.isEmpty else { continue }
            if let key = slot["apiKey"] as? String {
                next["\(customSlotKeyPrefix)\(id)"] = key
            }
        }
        return next
    }

    static func secretFields(in dict: [String: Any]) -> [String] {
        var fields = apiKeyFields
        for key in dict.keys
        where (key.hasPrefix(customSlotKeyPrefix) || key.hasPrefix(keyedProviderKeyPrefix))
            && !fields.contains(key) {
            fields.append(key)
        }
        return fields
    }

    /// Harvest API keys from a settings dict into the Keychain and return a
    /// sanitised copy with every key field blanked.
    ///
    /// On `.userEdit`, clearing a field in the UI removes the stored key — that is
    /// the only way to revoke one from inside the app.
    @discardableResult
    static func extractAndStore(
        from dict: [String: Any],
        origin: SettingsOrigin
    ) -> [String: Any] {
        let (bundle, writable) = loadBundle()
        let next = resolveBundle(current: bundle, from: dict, origin: origin)
        if writable, next != bundle, writeBundle(next) {
            // Legacy per-provider items would resurrect a deleted key the next
            // time the bundle needs migrating — drop them alongside. Only after
            // the bundle write actually landed.
            for field in apiKeyFields where bundle[field] != nil && next[field] == nil {
                delete(account: field)
            }
        }

        return sanitized(dict)
    }

    /// A settings dict with every secret blanked, for anything that leaves the
    /// app: a shared export must carry no key, whichever field holds it.
    static func sanitizedForExport(_ dict: [String: Any]) -> [String: Any] {
        var out = sanitized(dict)
        for key in out.keys where key.hasPrefix(customSlotKeyPrefix) || key.hasPrefix(keyedProviderKeyPrefix) {
            out[key] = ""
        }
        return out
    }

    private static func sanitized(_ dict: [String: Any]) -> [String: Any] {
        var sanitised = dict
        for field in apiKeyFields { sanitised[field] = "" }
        if var slots = sanitised["customProviders"] as? [[String: Any]] {
            for i in slots.indices {
                slots[i]["apiKey"] = ""
            }
            sanitised["customProviders"] = slots
        }
        if let keyed = sanitised["providerApiKeys"] as? [String: Any] {
            // Ids stay: the runtime and injection read which providers have a key.
            sanitised["providerApiKeys"] = keyed.mapValues { _ in "" }
        }
        return sanitised
    }

    /// Inject Keychain values into a settings dict, overwriting blank fields
    /// with whatever is stored in the Keychain.
    static func inject(
        into dict: [String: Any],
        bundleSource: () -> [String: String] = { loadBundle().map }
    ) -> [String: Any] {
        var enriched = dict
        let bundle = bundleSource()
        for (field, value) in bundle where !value.isEmpty {
            enriched[field] = value
        }
        if var slots = enriched["customProviders"] as? [[String: Any]] {
            for i in slots.indices {
                guard let id = slots[i]["id"] as? String, !id.isEmpty else { continue }
                let stored = bundle["\(customSlotKeyPrefix)\(id)"]
                if let stored, !stored.isEmpty {
                    slots[i]["apiKey"] = stored
                }
            }
            enriched["customProviders"] = slots
        }
        var keyed = (enriched["providerApiKeys"] as? [String: Any]) ?? [:]
        for (field, value) in bundle where field.hasPrefix(keyedProviderKeyPrefix) && !value.isEmpty {
            keyed[String(field.dropFirst(keyedProviderKeyPrefix.count))] = value
            enriched.removeValue(forKey: field)
        }
        if !keyed.isEmpty { enriched["providerApiKeys"] = keyed }
        return enriched
    }

    // MARK: - Private

    /// The credential bundle the app stored under its former name; macOS asks the user once.
    private static func codiqCredentialBundle() -> [String: String]? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.codiq.Codiq",
            kSecAttrAccount as String: "codiqCredentialBundle",
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        let json = (result as? Data).flatMap { String(data: $0, encoding: .utf8) }
        guard case .loaded(let map) = classifyBundleRead(status: status, json: json) else { return nil }
        return map
    }

    private static func baseQuery(account: String) -> [String: Any] {
        [
            kSecClass as String:            kSecClassGenericPassword,
            kSecAttrService as String:      service,
            kSecAttrAccount as String:      account,
            // Prevent Keychain items from being backed up to iCloud/iTunes
            // and from migrating to another device.
            kSecAttrAccessible as String:   kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
    }
}
