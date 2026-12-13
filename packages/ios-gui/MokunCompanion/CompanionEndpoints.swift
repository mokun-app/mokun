import Foundation
import Network

/// The origins one Mac answers on (Wi-Fi address, Tailscale address, ...). All share one port and one
/// pinned certificate, so any of them reaches the same Mac.
enum CompanionEndpoints {
    /// Per-candidate probe budget. Short, because the race only needs the first origin that answers and
    /// an address of another network times out instead of refusing; the default 15 s would stall every
    /// reconnect on the unreachable one.
    static let probeTimeout: TimeInterval = 4

    /// `scheme://host[:port]` with no path, lowercase scheme, no trailing slash; nil for anything but https.
    static func httpsOrigin(_ raw: String) -> String? {
        guard var components = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              components.scheme?.lowercased() == "https",
              let host = components.host, !host.isEmpty,
              components.path.isEmpty || components.path == "/",
              components.query == nil, components.fragment == nil
        else { return nil }
        components.scheme = "https"
        components.path = ""
        return components.string
    }

    /// Valid https origins of `raw`, in order, without duplicates and without `primary`.
    static func alternates(_ raw: [String], excluding primary: String) -> [String] {
        let skip = httpsOrigin(primary) ?? primary
        var seen: Set<String> = [skip]
        return raw.compactMap(httpsOrigin).filter { seen.insert($0).inserted }
    }

    /// What to remember after the Mac listed its origins: the list, plus every origin already known by
    /// name. An address belongs to one network and goes stale with it; a name is the route from any
    /// other network, and the Mac leaves it out whenever its own name lookup fails.
    static func learned(_ listed: [String], keeping known: [String], excluding primary: String) -> [String] {
        alternates(listed + known.filter(isNamed), excluding: primary)
    }

    /// True for an origin whose host is a DNS name, not an address literal.
    private static func isNamed(_ origin: String) -> Bool {
        guard let host = URLComponents(string: origin)?.host else { return false }
        let bare = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        return IPv4Address(bare) == nil && IPv6Address(bare) == nil
    }

    /// Order to try: the origin that worked last, the paired one, then the alternates; no duplicates.
    static func candidates(baseURL: String, alternates: [String], lastWorking: String?) -> [String] {
        var seen = Set<String>()
        return ([lastWorking, baseURL] + alternates).compactMap { $0 }.filter { seen.insert($0).inserted }
    }

    /// The `endpoints` of the runtime's /health answer; nil when absent (older Mac) or not a list.
    static func decode(health body: Data) -> [String]? {
        struct Health: Decodable { let endpoints: [String]? }
        return (try? JSONDecoder().decode(Health.self, from: body))?.endpoints
    }

    /// The first candidate whose probe returns any HTTP response, nil when none does. `probe` must run
    /// through the pinned session, so a candidate with another certificate never counts as answering.
    static func firstAnswering(
        _ candidates: [String], probe: @escaping @Sendable (String) async -> Bool
    ) async -> String? {
        await withTaskGroup(of: String?.self) { group in
            for origin in candidates {
                group.addTask { await probe(origin) ? origin : nil }
            }
            for await winner in group {
                if let winner {
                    group.cancelAll()
                    return winner
                }
            }
            return nil
        }
    }
}
