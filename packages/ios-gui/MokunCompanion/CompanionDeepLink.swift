import MokunGUIKit
import Foundation

/// What a `mokun-companion://` URL asks the app to do: the Share Extension hands text and a batch of shared
/// files over (`SharedFileHandover`), a pairing link (Messages, AirDrop, a camera scan of the Mac's QR) opens
/// the Add Mac flow with the link filled in.
enum CompanionDeepLink: Equatable {
    case share(text: String, batch: String? = nil)
    case pair(link: String)

    static func route(_ url: URL) -> CompanionDeepLink? {
        guard url.scheme == "mokun-companion" else { return nil }
        switch url.host {
        case "share":
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            let text = items.first(where: { $0.name == "text" })?.value ?? ""
            let batch = items.first(where: { $0.name == SharedFileHandover.batchQueryItem })?.value
                .flatMap { UUID(uuidString: $0)?.uuidString }
            return text.isEmpty && batch == nil ? nil : .share(text: text, batch: batch)
        case "pair":
            return PairingPayload(scanned: url.absoluteString) == nil ? nil : .pair(link: url.absoluteString)
        default:
            return nil
        }
    }
}

/// What the Add Mac sheet shows of a pairing link before the user trusts it: where it points and which
/// certificate it pins. Anything can open a `mokun-companion://pair` link, so a foreign address must be visible.
struct PairingFacts: Equatable {
    let address: String
    /// The first 16 hex digits of the pinned certificate hash, in groups of four.
    let fingerprint: String

    init?(link: String) {
        guard let payload = PairingPayload(scanned: link),
              let components = URLComponents(string: payload.url), let host = components.host else { return nil }
        address = components.port.map { "\(host):\($0)" } ?? host
        let digits = Array(payload.fingerprint.uppercased().prefix(16))
        fingerprint = stride(from: 0, to: digits.count, by: 4)
            .map { String(digits[$0..<min($0 + 4, digits.count)]) }.joined(separator: " ")
    }
}

/// A pairing link waiting for the Add Mac sheet.
struct PendingPairing: Identifiable, Equatable {
    let id = UUID()
    let link: String
}
