// Views/AppManagementPermissionView.swift
// Just-in-time guidance for the macOS "App Management" permission.
//
// Browser tools and escalated research fetches launch a private Chromium. macOS gates launching another .app behind App
// Management (kTCCServiceSystemPolicyAppBundles) and may post
// "Mokun was prevented from making changes to apps on your Mac".
//
// Unlike Microphone/Speech (AVCaptureDevice/SFSpeechRecognizer), App Management
// has NO request API and no way to query grant status. Interrupt on evidence:
// the runtime's `launchedBrowser` flag on a tool-call record.

import AppKit
import SwiftUI

@MainActor
@Observable
final class AppManagementPermissionModel {
    static let shared = AppManagementPermissionModel()

    var isPresented = false
    /// Only nudge once per app launch so a long research session never re-pops it.
    private var notedThisLaunch = false

    private init() {}

    var hasBeenDismissed: Bool {
        UserDefaults.standard.bool(forKey: MokunDefaultsKey.appManagementPromptDismissed)
    }

    /// The runtime stamps `launchedBrowser` on a tool-call record when the call spawned the
    /// bundled Chromium (always-launching tools at creation, fetches only after escalation or
    /// a blocked launch), so the client reads the flag instead of judging names or result text.
    func noteToolCalls(_ records: [ToolCallRecord]) {
        guard records.contains(where: { $0.launchedBrowser == true }) else { return }
        presentExplainerIfNeeded()
    }

    private func presentExplainerIfNeeded() {
        guard !hasBeenDismissed, !notedThisLaunch, !isPresented else { return }
        notedThisLaunch = true
        isPresented = true
    }

    func openSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles") {
            NSWorkspace.shared.open(url)
        }
        isPresented = false
    }

    func dismissForNow() {
        isPresented = false
    }

    func dontShowAgain() {
        UserDefaults.standard.set(true, forKey: MokunDefaultsKey.appManagementPromptDismissed)
        isPresented = false
    }
}

struct AppManagementPermissionSheet: View {
    @Bindable var model: AppManagementPermissionModel

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Image(systemName: "macwindow.badge.plus")
                    .font(MokunType.glyph(MokunIconSize.hero, weight: .regular))
                    .foregroundStyle(MokunTheme.accent)
                    .frame(width: 34)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Allow App Management for Mokun")
                        .mokunText(.heading)
                        .foregroundStyle(MokunTheme.ink)
                    Text("Required by the bundled research browser")
                        .font(MokunType.chrome(MokunType.label, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }

            Text(
                """
                Research fetches and browser tools launch Mokun's bundled Playwright Chromium (not your installed Chrome). macOS may still treat that nested browser as another app and show “Mokun was prevented from making changes to apps on your Mac.”

                Apple does not offer an in-app Allow button for this — unlike Microphone. Open Settings and turn on Mokun under Privacy & Security → App Management. If you already did that, choose Don't show again.
                """
            )
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)

            HStack(spacing: 10) {
                Button("Don't show again") { model.dontShowAgain() }
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.label))
                    .foregroundStyle(MokunTheme.inkMuted)

                Spacer()

                Button("Not now") { model.dismissForNow() }
                    .keyboardShortcut(.cancelAction)

                Button("Open Settings") { model.openSettings() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(24)
        .frame(width: 430)
    }
}
