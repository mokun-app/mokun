import Foundation

/// What the phone shows of the DevTools log: counts only. The runtime strips
/// rows for a companion (`projectDevtools`), and picks stay on the Mac.
struct BrowserPaneDiagnostics: Equatable, Sendable {
    let errors: Int
    let failedRequests: Int

    var isEmpty: Bool { errors <= 0 && failedRequests <= 0 }

    /// One read of `browserPaneDevtools`.
    enum Reading: Equatable, Sendable {
        /// The cursor passed in still holds: keep the counts on screen.
        case unchanged
        case counts(BrowserPaneDiagnostics, cursor: String?)
        case failed
    }

    /// Lenient: a reshaped count reads as zero, a refusal as `failed`.
    static func parse(_ data: Data) -> Reading {
        struct Console: Decodable { let counts: Counts? }
        struct Network: Decodable { let counts: Counts? }
        struct Counts: Decodable {
            let error: Int?
            let failed: Int?
        }
        struct Result: Decodable {
            let success: Bool?
            let unchanged: Bool?
            let cursor: String?
            let console: Console?
            let network: Network?
        }
        struct Reply: Decodable { let result: Result? }
        guard let result = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              result.success != false
        else { return .failed }
        if result.unchanged == true { return .unchanged }
        let counts = BrowserPaneDiagnostics(
            errors: result.console?.counts?.error ?? 0,
            failedRequests: result.network?.counts?.failed ?? 0)
        return .counts(counts, cursor: result.cursor)
    }
}
