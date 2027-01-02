// Models/SessionActivity.swift
// Every live chat's status — the runtime-owned `sessionActivity` map
// (runtime `agent/session/session-activity.ts`, Parallel Sessions L5).

import Foundation

/// The runtime's one status word per chat (runtime `ActivityStatus`): it already
/// ranks an open ask over the spinner over a past failure, so no client does.
enum SessionActivityStatus: String, Codable, Hashable {
    case waitingPermission = "waiting_permission"
    case waitingInput = "waiting_input"
    case running
    case failed
    case idle
}

/// One live chat of the runtime. The map covers the focused chat too; a chat
/// missing from it is idle and not loaded. Clients render it, never re-derive
/// it from `generating` / pending asks (those describe the focused chat only).
struct SessionActivity: Codable, Hashable {
    var status: SessionActivityStatus
    var generating: Bool
    var phase: String
    var pendingPermission: Bool
    var pendingUserInput: Bool
    /// The failure notice when the last run failed.
    var error: String?
    /// How the last run ended once it settled: completed / blocked / failed /
    /// cancelled (runtime `RunOutcome`; notification routing).
    var outcome: String?
    /// Its pull request waits for the user (runtime `PullRequestWaits`).
    var pullRequest: PullRequestWaits?

    struct PullRequestWaits: Codable, Hashable {
        let id: String
        let number: Int
        /// `ready` / `conflict` / `stuck`.
        let news: String
        /// The checks that failed again after a fix.
        var checks: String?
    }

    init(
        status: SessionActivityStatus = .idle,
        generating: Bool = false,
        phase: String = "idle",
        pendingPermission: Bool = false,
        pendingUserInput: Bool = false,
        error: String? = nil,
        outcome: String? = nil,
        pullRequest: PullRequestWaits? = nil
    ) {
        self.status = status
        self.generating = generating
        self.phase = phase
        self.pendingPermission = pendingPermission
        self.pendingUserInput = pendingUserInput
        self.error = error
        self.outcome = outcome
        self.pullRequest = pullRequest
    }

    /// Tolerant: a newer runtime dropping or retyping one flag must not drop
    /// the whole snapshot.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = (try? c.decodeIfPresent(SessionActivityStatus.self, forKey: .status)) ?? .idle
        generating = (try? c.decodeIfPresent(Bool.self, forKey: .generating)) ?? false
        phase = (try? c.decodeIfPresent(String.self, forKey: .phase)) ?? "idle"
        pendingPermission = (try? c.decodeIfPresent(Bool.self, forKey: .pendingPermission)) ?? false
        pendingUserInput = (try? c.decodeIfPresent(Bool.self, forKey: .pendingUserInput)) ?? false
        error = try? c.decodeIfPresent(String.self, forKey: .error)
        outcome = try? c.decodeIfPresent(String.self, forKey: .outcome)
        pullRequest = try? c.decodeIfPresent(PullRequestWaits.self, forKey: .pullRequest)
    }
}

/// What a sidebar row shows for its chat: the presentation of the runtime's
/// `status` word.
enum SessionRowStatus: Equatable {
    case idle
    case running
    case needsApproval
    case needsInput
    case failed(String)

    init(_ activity: SessionActivity?) {
        guard let activity else { self = .idle; return }
        switch activity.status {
        case .waitingPermission: self = .needsApproval
        case .waitingInput: self = .needsInput
        case .running: self = .running
        case .failed:
            let notice = activity.error?.nilIfEmpty
            self = .failed(notice ?? String(localized: "Last run failed"))
        case .idle: self = .idle
        }
    }

    /// VoiceOver value for the row.
    var accessibilityValue: String {
        switch self {
        case .idle: return ""
        case .running: return String(localized: "Generating response")
        case .needsApproval: return String(localized: "Needs approval")
        case .needsInput: return String(localized: "Waiting for your answer")
        case .failed: return String(localized: "Last run failed")
        }
    }
}
