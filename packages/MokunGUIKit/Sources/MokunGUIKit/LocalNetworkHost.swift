import Foundation

/// Hosts a page-requested open never reaches: a GET at a local service
/// (dev server, inference server, router admin) is a CSRF. Mirrors Tauri
/// `isLocalNetworkHost`; both are pinned by `contracts/mcp-app-open-link.json`.
public enum LocalNetworkHost {
    public static func isLocal(_ rawHost: String) -> Bool {
        var host = rawHost.lowercased()
        if host.hasPrefix("["), host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
        while host.hasSuffix(".") { host.removeLast() }
        if host.isEmpty { return true }
        if host == "localhost" || host.hasSuffix(".localhost") || host.hasSuffix(".local") { return true }
        var v6 = in6_addr()
        if host.contains(":") {
            guard inet_pton(AF_INET6, host, &v6) == 1 else { return true }
            return isLocal(v6: v6)
        }
        var v4 = in_addr()
        // inet_aton reads the short, hex and octal forms a browser normalizes too.
        if inet_aton(host, &v4) == 1 { return isLocal(v4: UInt32(bigEndian: v4.s_addr)) }
        // A dotless name (`router`, `nas`) only resolves through the LAN's search domain.
        return !host.contains(".") || intranetSuffixes.contains { host.hasSuffix($0) }
    }

    private static let intranetSuffixes = [".lan", ".home.arpa", ".internal", ".intranet", ".corp", ".private"]

    private static func isLocal(v4 address: UInt32) -> Bool {
        let a = address >> 24
        let b = (address >> 16) & 0xff
        return a == 0 || a == 10 || a == 127
            || (a == 100 && (b & 0xc0) == 64)
            || (a == 169 && b == 254)
            || (a == 172 && (16...31).contains(b))
            || (a == 192 && b == 168)
    }

    private static func isLocal(v6 address: in6_addr) -> Bool {
        let bytes = withUnsafeBytes(of: address) { Array($0) }
        if bytes.dropLast().allSatisfy({ $0 == 0 }), bytes[15] <= 1 { return true }  // :: and ::1
        if bytes[0] & 0xfe == 0xfc { return true }  // fc00::/7
        if bytes[0] == 0xfe, bytes[1] & 0xc0 == 0x80 { return true }  // fe80::/10
        let embedded = bytes[12...].reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
        if bytes[0..<10].allSatisfy({ $0 == 0 }), bytes[10] == 0xff, bytes[11] == 0xff {  // ::ffff:0:0/96
            return isLocal(v4: embedded)
        }
        if bytes[0..<4].elementsEqual([0x00, 0x64, 0xff, 0x9b]), bytes[4..<12].allSatisfy({ $0 == 0 }) {  // NAT64 64:ff9b::/96
            return isLocal(v4: embedded)
        }
        return false
    }
}

/// How a view's `ui/open-link` request is handled.
public enum McpAppOpenLink: Equatable, Sendable {
    case refuse
    case open(URL)
    case confirm(URL)

    public static func decide(_ raw: String, activated: Bool) -> McpAppOpenLink {
        guard let url = URL(string: raw), let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host, !LocalNetworkHost.isLocal(host) else { return .refuse }
        switch ArtifactLinkRule.pageRequestedOpen(url, activated: activated) {
        case .open(let url): return .open(url)
        case .confirm(let url): return .confirm(url)
        }
    }
}
