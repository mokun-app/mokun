import Foundation

/// Approved skill hooks (Settings → Shell): list the user's approvals for the
/// open project and revoke one. Revoking stops running hooks at once; the next
/// activation of that skill asks again.
extension SettingsViewModel {
    func reloadSkillHookApprovals(client: some SkillHookTrustClient) async {
        guard client.isConnected else { return }
        await runLatest(skillHookLoad, finally: { [weak self] in self?.skillHookApprovalsLoading = false }) { [weak self] in
            await self?.performReloadSkillHookApprovals(client: client)
        }
    }

    func revokeSkillHookApproval(_ approval: SkillHookApproval, client: some SkillHookTrustClient) async {
        guard skillHookRevokingId == nil else { return }
        await runQueued(skillHookMutations) { [weak self] in
            guard let self else { return }
            self.skillHookRevokingId = approval.skillId
            self.skillHookApprovalsError = nil
            defer { self.skillHookRevokingId = nil }
            do {
                // `revoked: false` means it was already gone — the refresh shows that.
                _ = try await client.revokeSkillHookTrust(skillId: approval.skillId)
            } catch {
                guard !Task.isCancelled else { return }
                self.skillHookApprovalsError = String(localized: "Failed to revoke \(approval.skillId): \(error.localizedDescription)")
                return
            }
            guard !Task.isCancelled else { return }
            await self.performReloadSkillHookApprovals(client: client)
        }
    }

    private func performReloadSkillHookApprovals(client: some SkillHookTrustClient) async {
        skillHookApprovalsLoading = true
        defer { if !Task.isCancelled { skillHookApprovalsLoading = false } }
        do {
            let approvals = try await client.listSkillHookTrust()
            guard !Task.isCancelled else { return }
            skillHookApprovals = approvals
            skillHookApprovalsError = nil
        } catch {
            guard !Task.isCancelled else { return }
            skillHookApprovalsError = String(localized: "Failed to load skill hook approvals: \(error.localizedDescription)")
        }
    }
}
