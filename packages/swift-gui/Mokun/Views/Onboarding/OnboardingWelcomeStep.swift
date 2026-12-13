// Views/Onboarding/OnboardingWelcomeStep.swift
// Step 1: who Mokun is, the three spaces, and where the data stays.

import SwiftUI

struct OnboardingWelcomeStep: View {
    let model: OnboardingViewModel

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: 40) {
                intro
                spaces
                VStack(spacing: 12) {
                    Button("Get started") { model.advance() }
                        .buttonStyle(MokunPrimaryButtonStyle(size: .hero))
                        .keyboardShortcut(.defaultAction)
                    OnboardingFootnote(
                        systemImage: "lock",
                        text: String(localized: "Your chats, files and memory stay on this Mac.")
                    )
                }
            }
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 16)
            .padding(.bottom, 48)
            .frame(maxWidth: .infinity)
        }
    }

    private var intro: some View {
        VStack(spacing: 20) {
            Image("mokun-logo")
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .frame(width: 72, height: 72)
                .accessibilityHidden(true)
            Text("Welcome to Mokun")
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("A coding, chat and design companion that runs on your Mac. Two minutes to set it up the way you like — every step can wait until later.")
                .font(MokunType.chrome(MokunType.heading))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: 640)
    }

    private var spaces: some View {
        let cards = Group {
            card(.code, String(localized: "Open a project and build it together."))
            card(.chat, String(localized: "Ask anything, no project needed."))
            card(.design, String(localized: "Sites, decks and prototypes with a live preview."))
        }
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 12) { cards.frame(minWidth: 200, idealWidth: 220, maxWidth: .infinity) }
                .fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 12) { cards }
        }
        .frame(maxWidth: OnboardingMetrics.columnWidth)
    }

    /// The start screen's own space card, shown as an introduction here.
    private func card(_ surface: ClientSurface, _ subtitle: String) -> some View {
        WelcomeSpaceCard(surface: surface, subtitle: subtitle, isLastUsed: false, isLaunching: false, action: {})
            .allowsHitTesting(false)
    }
}
