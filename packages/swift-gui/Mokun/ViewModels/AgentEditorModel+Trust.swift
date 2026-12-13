import Foundation

// The trust gate of the editor: a project or imported file lists grants, a script and unattended
// triggers, and none of it counts until the person has read it and said so. Nothing here trusts
// automatically; "Trust this automation" is the one path, and it echoes the digest the person saw.

extension AgentEditorModel {
    /// The file asks for powers the user has not vouched for (or changed since).
    var needsTrust: Bool { draft.trust.needsTrust }

    /// The card describes the form, trust applies to the saved file: with edits in between the user would read one
    /// thing and vouch for another, so the button waits for Save.
    var trustWaitsForSave: Bool { hasUnsavedChanges }

    /// What the file asks for, to be read before trusting it.
    var trustRequest: AgentTrustRequest {
        AgentTrustRequest.make(
            draft: draft,
            grantsSummary: permissions.summary,
            triggerWording: { [self] in summary(of: $0) }
        )
    }

    func trustAgent() {
        guard needsTrust, !isTrusting, !trustWaitsForSave else { return }
        isTrusting = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isTrusting = false }
            if self.draft.trustDigest == nil { await self.loadTrustDigest() }
            guard let digest = self.draft.trustDigest else {
                if self.failure?.kind != .trust { self.fail(.trust, String(localized: "The saved file could not be read, so it cannot be trusted yet.")) }
                return
            }
            do {
                try await self.api.trustAgent(name: self.draft.name, projectId: self.projectKey, digest: digest)
                guard !Task.isCancelled else { return }
                self.draft.trust = .trusted
                self.clearFailure(.trust)
                self.onTrusted?()
            } catch {
                self.fail(.trust, error)
            }
        }
    }

    // MARK: Link permission

    /// Links may start this agent without asking.
    var hasLinkPermission: Bool {
        _ = linkPermissionRevision
        return draft.savedName != nil && AgentLinkConsent().hasConsent(forAgent: draft.name)
    }

    func revokeLinkPermission() {
        AgentLinkConsent().revoke(agent: draft.name)
        linkPermissionRevision += 1
    }
}

/// The list the trust card shows: grants in words, the command a script runs, the triggers.
struct AgentTrustRequest: Equatable {
    var changedSinceTrusted: Bool
    var grantsSummary: String
    var script: String?
    var triggers: [String]

    static func make(draft: AgentDraft, grantsSummary: String, triggerWording: (AgentTrigger) -> String) -> AgentTrustRequest {
        AgentTrustRequest(
            changedSinceTrusted: draft.trust == .changed,
            grantsSummary: draft.grants.isEmpty ? "" : grantsSummary,
            script: draft.usesScript ? draft.trimmedScript.nilIfEmpty : nil,
            triggers: draft.triggers.map(triggerWording)
        )
    }

    var isEmpty: Bool { grantsSummary.isEmpty && script == nil && triggers.isEmpty }
}
