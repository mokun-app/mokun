// Views/Onboarding/OnboardingReadyStep.swift
// Last step: what Mokun will use, a way back to each step, and three starters.

import SwiftUI

struct OnboardingReadyStep: View {
    let model: OnboardingViewModel

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(RecentProjectsStore.self) private var recentProjects

    private var hasModel: Bool { apiService.cachedSettings?.hasSelectedProvider == true }

    /// The closing screen is one centred column, narrower than the working steps.
    static let columnWidth: CGFloat = 640

    /// Centred when it fits; a longer subtitle or larger text scrolls instead of pushing the footer.
    var body: some View {
        ViewThatFits(in: .vertical) {
            column.frame(maxHeight: .infinity)
            ScrollView { column }.scrollBounceBehavior(.basedOnSize)
        }
    }

    private var column: some View {
        VStack(spacing: OnboardingMetrics.blockGap) {
            header
            summary
            starters
        }
        .frame(maxWidth: Self.columnWidth)
        .padding(.horizontal, OnboardingMetrics.stepInset)
        .padding(.vertical, 20)
        .frame(maxWidth: .infinity)
    }

    private var header: some View {
        VStack(spacing: 8) {
            OnboardingCup(size: 52)
            Text(hasModel ? String(localized: "You're all set") : String(localized: "Almost ready"))
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text(hasModel
                ? String(localized: "Here is what Mokun will use.")
                : String(localized: "Mokun needs a model to answer. Add one now, or open Mokun and add it later."))
                .font(MokunType.chrome(MokunType.sectionTitle))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: - Summary

    private var summary: some View {
        let rows = model.summary(apiService: apiService)
        return VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                summaryRow(row)
                if index < rows.count - 1 { MokunDivider().padding(.horizontal, 16) }
            }
        }
        .onboardingPanel()
    }

    private func summaryRow(_ row: OnboardingSummaryRow) -> some View {
        HStack(spacing: 12) {
            statusMark(row)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .accessibilityHidden(true)
            Text(row.title)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 112, alignment: .leading)
            Text(row.value)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(row.isConfigured ? MokunTheme.ink : row.step == .model ? MokunTheme.warning : MokunTheme.inkMuted)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Change") { model.go(to: row.step) }
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .focusEffectDisabled()
                .accessibilityLabel(String(localized: "Change \(row.title)", comment: "Onboarding summary: go back to a step"))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    /// A quiet check for what is set, a warning for the missing model, nothing for a step left open.
    @ViewBuilder
    private func statusMark(_ row: OnboardingSummaryRow) -> some View {
        if row.isConfigured {
            MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(MokunTheme.success)
        } else if row.step == .model {
            MokunSymbolImage(name: "exclamationmark.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(MokunTheme.warning)
        } else {
            Circle().fill(MokunTheme.border).frame(width: 5, height: 5)
        }
    }

    // MARK: - Starters

    private var starters: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Try one to start")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
            HStack(alignment: .top, spacing: 12) { starterCards }
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var starterCards: some View {
        ForEach(OnboardingStarter.all) { starter in
                OnboardingStarterCard(starter: starter) {
                    OnboardingLauncher.start(
                        starter.surface,
                        prompt: starter.prompt,
                        appState: appState,
                        runtimeManager: runtimeManager,
                        chatProjects: chatProjects,
                        recentProjects: recentProjects
                    )
                }
        }
    }
}

private struct OnboardingStarterCard: View {
    let starter: OnboardingStarter
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                OnboardingLogoTile(isHighlighted: true, size: MokunControlSize.regularIcon) {
                    MokunSymbolImage(name: starter.surface.systemImage, pointSize: MokunIconSize.toolbar, weight: .medium)
                        .foregroundStyle(MokunTheme.accent)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(starter.surface.label)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                    Text(starter.prompt)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.ink)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2, reservesSpace: true)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(shape.fill(MokunTheme.panelBackground))
            .overlay(shape.strokeBorder(isHovered ? MokunTheme.border : MokunTheme.borderSoft, lineWidth: 1))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
        .accessibilityLabel("\(starter.surface.label): \(starter.prompt)")
    }
}
