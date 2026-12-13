// Views/ChatgptPlanSignInView.swift
// Credential area of the "ChatGPT" provider: the user signs in with a ChatGPT
// plan in the browser instead of pasting an API key. Layout only; the state
// machine is `ChatgptPlanViewModel`.

import AppKit
import SwiftUI

struct ChatgptPlanSignInView: View {
    let vm: ChatgptPlanViewModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var linkCopied = false

    private var status: ChatgptPlanStatus { vm.status }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            switch status.state {
            case .signingIn:
                waiting
            case .signedIn:
                signedIn
            case .needsReauth:
                note(String(localized: "Your ChatGPT sign-in has expired. Sign in again to keep using your plan."))
                signInButtons
            case .signedOut, .unknown:
                if !vm.lastSignOutRevoked {
                    note(String(localized: "Signed out here, but the sign-in could not be revoked at OpenAI. You can remove it in your ChatGPT settings."))
                }
                signInButtons
            }
            if linkCopied, status.state == .signingIn { copiedConfirmation }
            if let message = status.error ?? vm.errorMessage {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            note(String(localized: "Requests with this provider use the included usage of your ChatGPT plan. Limits are managed in your ChatGPT settings."))
        }
        .task { await vm.refresh(api: apiService) }
        .onChange(of: status.state) { _, new in
            if new != .signingIn { linkCopied = false }
        }
        .onDisappear { vm.stopPolling() }
    }

    // MARK: - States

    private var continueButton: some View {
        Button {
            Task { await vm.signIn(api: apiService) }
        } label: {
            // OpenAI's sign-in branding: the label is English in every language.
            Text("Continue with ChatGPT")
        }
        .buttonStyle(MokunPrimaryButtonStyle())
        .disabled(vm.isBusy)
    }

    private var signInButtons: some View {
        HStack(spacing: 8) {
            continueButton
            copyLinkButton
        }
    }

    /// For a browser, profile or container other than the one Mokun would open.
    private var copyLinkButton: some View {
        Button("Copy sign-in link") {
            Task {
                guard let link = await vm.signInLink(api: apiService) else { return }
                ConcealedPasteboard.copy(link)
                linkCopied = true
            }
        }
        .buttonStyle(MokunSecondaryButtonStyle())
        .disabled(vm.isBusy)
    }

    private var copiedConfirmation: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label("Link copied", systemImage: "checkmark.circle.fill")
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.success)
            note(String(localized: "Open the link in the browser, profile or container where you want to sign in."))
        }
    }

    private var waiting: some View {
        HStack(spacing: 10) {
            MokunSpinner()
            Text("Waiting for the browser…")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
            Spacer()
            if status.signInUrl != nil { copyLinkButton }
            Button("Cancel") {
                Task { await vm.cancelSignIn(api: apiService) }
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(vm.isBusy)
        }
    }

    @ViewBuilder
    private var signedIn: some View {
        Label(signedInTitle, systemImage: "checkmark.circle.fill")
            .font(MokunType.chrome(MokunType.body, weight: .medium))
            .foregroundStyle(MokunTheme.success)
        if status.planUsageEnabled {
            note(String(localized: "Using ChatGPT plan"))
        } else {
            Label(
                String(localized: "ChatGPT plan usage is not enabled for this sign-in. Continue with ChatGPT again to allow it."),
                systemImage: "exclamationmark.triangle.fill"
            )
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.warning)
            .fixedSize(horizontal: false, vertical: true)
            continueButton
        }
        HStack(spacing: 8) {
            if let url = status.usageURL {
                Button {
                    NSWorkspace.shared.open(url)
                } label: {
                    Label("Manage usage", systemImage: "arrow.up.right.square")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
            Button("Sign out") {
                Task { await vm.signOut(api: apiService) }
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(vm.isBusy)
        }
    }

    private var signedInTitle: String {
        guard let email = status.email, !email.isEmpty else { return String(localized: "Signed in") }
        return String(localized: "Signed in as \(email)")
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }
}
