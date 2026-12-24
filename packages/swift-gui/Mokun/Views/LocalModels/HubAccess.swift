// Views/LocalModels/HubAccess.swift
// The sign-in at Hugging Face and what else a model needs whose publisher asks for an agreement.

import SwiftUI

/// In "Find models", in place of the versions: the two steps to a model that is not open to everyone.
struct HubAgreementCard: View {
    let repo: String
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let account = apiService.chromeState?.localEngine?.account
        let isSignedIn = account?.state == .signedIn
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: "lock", pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .frame(width: HubStep<EmptyView>.markSize)
                    .accessibilityHidden(true)
                Text("The publisher asks for your agreement")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            MokunDivider()
            HubStep(
                number: 1,
                isDone: isSignedIn,
                title: isSignedIn ? HubAccountText.signedIn(account) : String(localized: "Sign in to Hugging Face"),
                detail: isSignedIn ? nil : HubAccountText.failure(account) ?? String(localized: "Mokun may then read your name and the models you have access to, nothing else."),
                isProblem: account?.failure != nil
            ) {
                if !isSignedIn { HubSignInButton(account: account, local: local, id: repo) }
            }
            MokunDivider()
            HubStep(
                number: 2,
                title: String(localized: "Agree to the terms on the model's page"),
                detail: isSignedIn
                    ? String(localized: "Some publishers approve by hand. That can take a few days; Mokun checks again whenever you come back.")
                    : String(localized: "Your name and email address go to the publisher.")
            ) { page(isNext: isSignedIn) }
        }
        .onboardingPanel()
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private func page(isNext: Bool) -> some View {
        if let url = URL(string: "https://huggingface.co/\(repo)") {
            let label = HubOutwardLabel(title: String(localized: "Open page", comment: "Button: opens a model's page on Hugging Face"))
            if isNext {
                Link(destination: url) { label }.buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            } else {
                Link(destination: url) { label }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }
}

/// In Settings, beside the folders and the engine.
struct HubAccountSection: View {
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let account = apiService.chromeState?.localEngine?.account {
            let isSignedIn = account.state == .signedIn
            settingsSection("Hugging Face") {
                SettingsRow(
                    title: isSignedIn ? HubAccountText.signedIn(account) : String(localized: "Models that need an agreement"),
                    detail: isSignedIn
                        ? String(localized: "For models that need an agreement.")
                        : HubAccountText.failure(account) ?? String(localized: "Sign in to download them. All others work without.")
                ) {
                    if isSignedIn {
                        Button("Sign out") { Task { await local.actOnHubAccount(.signOut, apiService) } }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .disabled(local.busyId != nil)
                    } else {
                        HubSignInButton(account: account, local: local, isNext: false)
                    }
                }
            }
        }
    }
}

/// Opens the browser; until it comes back, the way out of waiting.
private struct HubSignInButton: View {
    let account: HubAccount?
    let local: LocalModelsViewModel
    var id = ""
    var isNext = true

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if account?.state == .signingIn {
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Waiting for the browser…").font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkSecondary)
                Button("Cancel") { act(.cancel) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            .fixedSize()
        } else {
            let label = HubOutwardLabel(title: String(localized: "Sign in"))
            Group {
                if isNext {
                    Button { act(.signIn) } label: { label }.buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                } else {
                    Button { act(.signIn) } label: { label }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
            .disabled(local.busyId != nil)
        }
    }

    private func act(_ action: HubAccountAction) {
        Task { await local.actOnHubAccount(action, for: id, apiService) }
    }
}

/// The words of a button that leads to the browser.
private struct HubOutwardLabel: View {
    let title: String

    var body: some View {
        HStack(spacing: 4) {
            Text(title)
            MokunSymbolImage(name: "arrow.up.right", pointSize: MokunIconSize.chevron, weight: .semibold).accessibilityHidden(true)
        }
        .fixedSize()
    }
}

private struct HubStep<Control: View>: View {
    static var markSize: CGFloat { 22 }

    let number: Int
    var isDone = false
    let title: String
    let detail: String?
    var isProblem = false
    @ViewBuilder let control: () -> Control

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            mark
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(MokunType.chrome(MokunType.bodySmall, weight: .semibold)).foregroundStyle(MokunTheme.ink)
                if let detail {
                    Text(detail)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(isProblem ? MokunTheme.danger : MokunTheme.inkSecondary)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            control()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    @ViewBuilder private var mark: some View {
        if isDone {
            MokunSymbolImage(name: "checkmark.circle.fill", pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.success)
                .frame(width: Self.markSize, height: Self.markSize)
                .accessibilityHidden(true)
        } else {
            Text(verbatim: "\(number)")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(width: Self.markSize, height: Self.markSize)
                .overlay(Circle().strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
        }
    }
}

enum HubAccountText {
    static func signedIn(_ account: HubAccount?) -> String {
        String(localized: "Signed in as \(account?.name ?? "")")
    }

    static func failure(_ account: HubAccount?) -> String? {
        switch account?.failure {
        case nil: nil
        case .declined: String(localized: "You did not allow access on Hugging Face.")
        case .timedOut: String(localized: "The sign-in took too long. Try again.")
        case .unreachable: String(localized: "Hugging Face cannot be reached.")
        case .expired: String(localized: "Your sign-in at Hugging Face has ended. Sign in again.")
        case .noSafePlace: String(localized: "Your Mac's keychain could not store the sign-in.")
        }
    }
}
