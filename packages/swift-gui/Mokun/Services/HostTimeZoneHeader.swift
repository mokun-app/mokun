import Foundation

/// The zone this Mac is in, sent with every request to the runtime: agent schedules are planned in the zone
/// of the client that reports one, so "08:00" means 08:00 where the user is.
enum HostTimeZoneHeader {
    static let name = "X-Mokun-Time-Zone"

    /// The IANA identifier of the zone the system is in now.
    static func value(_ zone: TimeZone = .current) -> String { zone.identifier }

    /// Stamps the request. The value is read per request: `TimeZone.current` is cached until
    /// `refreshSystemZone()` runs, so a session-wide header would keep the zone of launch.
    static func apply(to request: inout URLRequest, zone: TimeZone = .current) {
        request.setValue(value(zone), forHTTPHeaderField: name)
    }

    /// Drops the cached system zone after the user (or travel) changed it.
    static func refreshSystemZone() {
        NSTimeZone.resetSystemTimeZone()
    }
}
