// Views/Onboarding/OnboardingTerminalStep.swift
// Step 6: the `mokun` command for every terminal. Says before the click why macOS will ask for the
// password; once the command is there, three examples take that place.

import SwiftUI

struct OnboardingTerminalStep: View {
    let command: TerminalCommandModel

    var body: some View {
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Mokun in the terminal"),
                subtitle: String(localized: "Type “mokun” in a project folder and carry on there, with the same models, chats and settings.")
            )
            HStack(alignment: .top, spacing: 20) {
                VStack(alignment: .leading, spacing: 20) {
                    row
                    switch command.status {
                    case .off: reasons
                    case .on: examples
                    case .taken, .unavailable: EmptyView()
                    }
                }
                .frame(width: 412)
                OnboardingTerminalPicture()
            }
        }
        .onboardingContentArea()
        .onAppear { command.refresh() }
    }

    // MARK: - The command

    private var row: some View {
        HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: true) {
                MokunSymbolImage(name: "terminal", pointSize: MokunIconSize.toolbar, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text("“mokun” command")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(detail)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if command.status == .on {
                OnboardingStatusChip(text: String(localized: "Set up", comment: "Status of the mokun terminal command: it is there"))
            } else if command.status == .off {
                Button("Set up…") { command.setEnabled(true) }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .regular))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .onboardingPanel()
    }

    private var detail: String {
        command.status == .on
            ? String(localized: "Works in every terminal")
            : command.note ?? String(localized: "Not set up yet", comment: "Onboarding summary: step left open")
    }

    // MARK: - Below it

    private var reasons: some View {
        section(String(localized: "Why does the Mac ask for the password?"), spacing: 14) {
            reason(
                "terminal",
                String(localized: "So that every terminal finds the command"),
                String(localized: "It goes into a folder that every terminal searches. The folder belongs to macOS, so this needs your consent.")
            )
            reason(
                "lock",
                String(localized: "Mokun does not see your password"),
                String(localized: "macOS asks for it. All that is added is a link to the Mokun app.")
            )
            reason(
                "arrow.clockwise",
                String(localized: "Once is enough"),
                String(localized: "Updates do not ask again.")
            )
        }
    }

    private func reason(_ symbol: String, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            MokunSymbolImage(name: symbol, pointSize: MokunIconSize.title, weight: .medium)
                .foregroundStyle(MokunTheme.accent)
                .frame(width: MokunControlSize.miniIcon)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(text)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var examples: some View {
        section(String(localized: "Try it in a project folder"), spacing: 12) {
            example("mokun", String(localized: "opens Mokun in this folder", comment: "What typing mokun does"))
            example("mokun -c", String(localized: "continues the last chat", comment: "What typing mokun -c does"))
            example("mokun -p \"…\"", String(localized: "answers once, without the interface", comment: "What typing mokun -p does"))
        }
    }

    private func example(_ typed: String, _ text: String) -> some View {
        HStack(spacing: 12) {
            Text(verbatim: typed)
                .font(MokunType.mono(MokunType.monoCaption, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .frame(width: 116, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous).fill(MokunTheme.panelMuted))
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
        .accessibilityElement(children: .combine)
    }

    private func section<Content: View>(_ title: String, spacing: CGFloat, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: spacing) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
            content()
        }
        .padding(.horizontal, 16)
    }
}

/// The terminal client in a terminal window, drawn. Dark in both themes and English, as the client itself is.
private struct OnboardingTerminalPicture: View {
    var body: some View {
        let frame = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(spacing: 0) {
            Text(verbatim: "checkout-api")
                .frame(maxWidth: .infinity)
                .frame(height: 32)
                .background(MokunTheme.panelMuted)
            screen
                .padding(.horizontal, 20)
                .padding(.top, 32)
                .padding(.bottom, 12)
                .frame(height: 316)
        }
        .font(MokunType.glyph(MokunType.badge, design: .monospaced))
        .foregroundStyle(MokunTheme.inkSecondary)
        .lineLimit(1)
        .background(MokunTheme.windowBackground)
        .clipShape(frame)
        .overlay(frame.strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
        .environment(\.colorScheme, .dark)
        .mokunElevation(.raised)
        .accessibilityHidden(true)
    }

    private var screen: some View {
        VStack(spacing: 16) {
            Image("mokun-wordmark")
                .resizable()
                .scaledToFit()
                .frame(width: 196)
                .foregroundStyle(MokunTheme.accentFill)
            Text(verbatim: "Monday! Fresh slate, fresh energy.").foregroundStyle(MokunTheme.ink)
            prompt
            HStack(spacing: 14) {
                key("ctrl+s", "chats")
                key("ctrl+t", "settings")
                key("ctrl+p", "commands")
            }
            Spacer(minLength: 0)
            Text(verbatim: "~/checkout-api:main").frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var prompt: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(verbatim: "Describe what to build, fix or explain")
            HStack(spacing: 8) {
                Text(verbatim: "Accept edits")
                    .foregroundStyle(MokunTheme.onAccent)
                    .padding(.horizontal, 6)
                    .background(MokunTheme.accentFill)
                Text(verbatim: "harbor-35b-a3b").foregroundStyle(MokunTheme.ink)
                Text(verbatim: "LM Studio")
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MokunTheme.panelMuted)
        .overlay(alignment: .leading) { MokunTheme.accentFill.frame(width: 2) }
    }

    private func key(_ keys: String, _ name: String) -> some View {
        HStack(spacing: 8) {
            Text(verbatim: keys).foregroundStyle(MokunTheme.ink)
            Text(verbatim: name)
        }
    }
}
