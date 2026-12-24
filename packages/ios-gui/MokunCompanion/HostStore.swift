import Foundation
import OSLog
import Security

/// Saved hosts (Mac or PC). Metadata (name, URL) in UserDefaults; tokens in Keychain.
@MainActor
final class HostStore: ObservableObject {
    @Published private(set) var hosts: [CompanionHost] = []
    @Published private(set) var selectedHostId: UUID?

    private let defaultsKey = "companionHosts"
    private let selectedKey = "companionSelectedHost"
    /// Told the Mac being removed and its token, while the phone still holds it.
    var signOut: (CompanionHost, String) -> Void = { HostSignOut.send(to: $0, token: $1) }
    var tokens = HostTokens.keychain

    /// The Mac the tabs show: the chosen one, else the only one saved. nil sends the app to the Mac list.
    var selectedHost: CompanionHost? {
        hosts.first { $0.id == selectedHostId } ?? (hosts.count == 1 ? hosts.first : nil)
    }

    init() {
        if let data = UserDefaults.standard.data(forKey: defaultsKey),
           let decoded = Self.decodeHosts(data) {
            hosts = decoded
        }
        selectedHostId = UserDefaults.standard.string(forKey: selectedKey).flatMap(UUID.init(uuidString:))
        ChatCache.activate(selectedHost?.id)
    }

    /// One unreadable entry costs that entry, never the whole list (and with it every token's owner).
    nonisolated static func decodeHosts(_ data: Data) -> [CompanionHost]? {
        struct Lossy: Decodable {
            let host: CompanionHost?
            init(from decoder: Decoder) throws { host = try? CompanionHost(from: decoder) }
        }
        return (try? JSONDecoder().decode([Lossy].self, from: data))?.compactMap(\.host)
    }

    func select(_ host: CompanionHost) {
        selectedHostId = host.id
        UserDefaults.standard.set(host.id.uuidString, forKey: selectedKey)
        ChatCache.activate(host.id)
    }

    /// Saves the Mac and its token; false (nothing added) when the Keychain refuses the token.
    @discardableResult
    func add(name: String, baseURL: String, fingerprint: String, token: String, kind: HostKind = .mac, alternateURLs: [String] = []) -> Bool {
        let base = Self.normalize(baseURL)
        let host = CompanionHost(
            name: name, baseURL: base, fingerprint: fingerprint, kind: kind,
            alternateURLs: CompanionEndpoints.alternates(alternateURLs, excluding: base))
        guard tokens.set(token, host.id.uuidString) else { return false }
        hosts.append(host)
        persist()
        select(host)
        return true
    }

    func setKind(_ kind: HostKind, for hostId: UUID) {
        guard let index = hosts.firstIndex(where: { $0.id == hostId }), hosts[index].kind != kind else { return }
        if hosts[index].name == HostKind.defaultName(of: hosts[index].kind) { hosts[index].name = HostKind.defaultName(of: kind) }
        hosts[index].kind = kind
        persist()
    }

    func setAlternateURLs(_ urls: [String], for hostId: UUID) {
        guard let index = hosts.firstIndex(where: { $0.id == hostId }) else { return }
        let clean = CompanionEndpoints.alternates(urls, excluding: hosts[index].baseURL)
        guard hosts[index].alternateURLs != clean else { return }
        hosts[index].alternateURLs = clean
        persist()
    }

    func remove(_ host: CompanionHost) {
        signOut(host, token(for: host))
        hosts.removeAll { $0.id == host.id }
        if selectedHostId == host.id {
            selectedHostId = nil
            UserDefaults.standard.removeObject(forKey: selectedKey)
        }
        persist()
        tokens.delete(host.id.uuidString)
        ChatCache.purge(host: host.id)
        Outbox.shared.forget(host: host.id)
        if ChatCache.activeHost == host.id { ChatCache.activate(selectedHost?.id) }
    }

    func token(for host: CompanionHost) -> String {
        tokens.get(host.id.uuidString) ?? ""
    }

    func updateToken(_ token: String, for host: CompanionHost) {
        _ = tokens.set(token, host.id.uuidString)
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(hosts) {
            UserDefaults.standard.set(data, forKey: defaultsKey)
        }
    }

    private static func normalize(_ raw: String) -> String {
        var url = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if !url.contains("://") { url = "https://" + url }
        while url.hasSuffix("/") { url.removeLast() }
        return url
    }
}

/// Where the tokens are kept, by account. The Keychain refuses an unsigned app, which the test build is.
struct HostTokens {
    let set: (_ token: String, _ account: String) -> Bool
    let get: (_ account: String) -> String?
    let delete: (_ account: String) -> Void

    static var keychain: HostTokens {
        HostTokens(
            set: { Keychain.set($0, account: $1) },
            get: { Keychain.get(account: $0) },
            delete: { Keychain.delete(account: $0) })
    }
}

private enum Keychain {
    private static let service = "dev.mokun.companion.token"

    static func set(_ value: String, account: String) -> Bool {
        let key: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        let data = Data(value.utf8)
        // Update first: a failed add must not cost the token that is already stored.
        var status = SecItemUpdate(key as CFDictionary, [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ] as CFDictionary)
        if status == errSecItemNotFound {
            var add = key
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        if status != errSecSuccess {
            Logger(subsystem: "dev.mokun.companion", category: "keychain")
                .error("Keychain write failed: OSStatus \(status)")
        }
        return status == errSecSuccess
    }

    static func get(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
    }
}
