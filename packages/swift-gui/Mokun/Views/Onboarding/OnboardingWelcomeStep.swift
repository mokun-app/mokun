// Views/Onboarding/OnboardingWelcomeStep.swift
// Step 1: who Mokun is, the three spaces, and where the data stays. The riso cup on its paper panel
// stands left, behind the title bar; there is no step strip and no footer bar here.

import SwiftUI

struct OnboardingWelcomeStep: View {
    let model: OnboardingViewModel

    var body: some View {
        HStack(spacing: 0) {
            OnboardingPaperPanel()
            VStack(alignment: .leading, spacing: 24) {
                intro
                spaces
                actions
                OnboardingFootnote(
                    systemImage: "lock",
                    text: String(localized: "Your chats, files and memory stay on this Mac.")
                )
            }
            .padding(.leading, 64)
            .padding(.trailing, 64)
            .padding(.top, 20)
            .padding(.bottom, 40)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }

    private var intro: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Welcome to Mokun")
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("A coding, chat and design companion that runs on your Mac. Two minutes to set up — every step can wait.")
                .font(MokunType.chrome(MokunType.sectionTitle))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var spaces: some View {
        VStack(alignment: .leading, spacing: 14) {
            space(.code, String(localized: "Open a project and build it together."))
            space(.chat, String(localized: "Ask anything, no project needed."))
            space(.design, String(localized: "Sites, decks and prototypes with a live preview."))
        }
    }

    private func space(_ surface: ClientSurface, _ line: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            OnboardingLogoTile(isHighlighted: true, size: MokunControlSize.regularIcon) {
                MokunSymbolImage(name: surface.systemImage, pointSize: MokunIconSize.toolbar, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(surface.label)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(line)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var actions: some View {
        HStack(spacing: 14) {
            Button("Get started") { model.advance() }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .keyboardShortcut(.defaultAction)
            Button("Skip setup") { model.skipSetup() }
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .focusEffectDisabled()
        }
        .padding(.top, 6)
    }
}
