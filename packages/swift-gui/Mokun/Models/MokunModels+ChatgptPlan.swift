// Models/MokunModels+ChatgptPlan.swift
// Sign-in with a ChatGPT plan: the runtime owns the OAuth flow and the tokens;
// the Mac only shows this status (`getChatgptPlanStatus` and its siblings).

import Foundation

/// `signIn` value of the runtime's provider rows that sign in with a ChatGPT plan.
let chatgptPlanSignInKind = "chatgpt-plan"

/// A state a newer runtime may add decodes as `.unknown`, which the UI treats
/// like signed out (the sign-in button stays reachable).
enum ChatgptPlanState: String, Codable, Equatable, Sendable {
    case signedOut = "signed_out"
    case signingIn = "signing_in"
    case signedIn = "signed_in"
    case needsReauth = "needs_reauth"
    case unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ChatgptPlanState(rawValue: raw) ?? .unknown
    }
}

struct ChatgptPlanStatus: Codable, Equatable, Sendable {
    static let defaultUsageUrl = "https://chatgpt.com/settings/usage"

    var state: ChatgptPlanState
    var email: String?
    /// False when the user signed in but did not grant plan usage.
    var planUsageEnabled: Bool
    var error: String?
    var usageUrl: String
    /// The authorize address, only while the runtime waits for the browser; https only.
    var signInUrl: String?

    init(
        state: ChatgptPlanState,
        email: String? = nil,
        planUsageEnabled: Bool = false,
        error: String? = nil,
        usageUrl: String = ChatgptPlanStatus.defaultUsageUrl,
        signInUrl: String? = nil
    ) {
        self.state = state
        self.email = email
        self.planUsageEnabled = planUsageEnabled
        self.error = error
        self.usageUrl = usageUrl
        self.signInUrl = Self.httpsAddress(signInUrl)
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        state = (try? c.decode(ChatgptPlanState.self, forKey: .state)) ?? .unknown
        email = try? c.decodeIfPresent(String.self, forKey: .email)
        planUsageEnabled = (try? c.decode(Bool.self, forKey: .planUsageEnabled)) ?? false
        error = try? c.decodeIfPresent(String.self, forKey: .error)
        usageUrl = (try? c.decode(String.self, forKey: .usageUrl)) ?? Self.defaultUsageUrl
        signInUrl = Self.httpsAddress(try? c.decodeIfPresent(String.self, forKey: .signInUrl))
    }

    private static func httpsAddress(_ raw: String?) -> String? {
        guard let raw, let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host != nil else { return nil }
        return raw
    }

    static let signedOut = ChatgptPlanStatus(state: .signedOut)

    /// The usage page, only when the runtime sent a plain https address.
    var usageURL: URL? {
        guard let url = URL(string: usageUrl), url.scheme?.lowercased() == "https", url.host != nil else { return nil }
        return url
    }
}

struct ChatgptPlanSignOutResult: Codable, Equatable, Sendable {
    let status: ChatgptPlanStatus
    /// False when the runtime signed out locally but could not revoke the token at OpenAI.
    let revoked: Bool
}
