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

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 32) {
                if hasModel {
                    OnboardingStepHeader(
                        title: String(localized: "You're all set"),
                        subtitle: String(localized: "Here is what Mokun will use. Everything can be changed later.")
                    )
                } else {
                    OnboardingStepHeader(
                        title: String(localized: "Almost ready"),
                        subtitle: String(localized: "Mokun needs a model to answer. Add one now, or open Mokun and add it later.")
                    )
                }
                summary
                starters
                actions
            }
            .frame(maxWidth: 720)
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
            .frame(maxWidth: .infinity)
        }
    }

    // MARK: - Actions

    private var hasModel: Bool { apiService.cachedSettings?.hasSelectedProvider == true }

    /// Without a model the first call to action is to add one; "Open Mokun" stays available.
    @ViewBuilder
    private var actions: some View {
        let openMokun = { OnboardingLauncher.openMokun(appState: appState) }
        HStack(spacing: 12) {
            if hasModel {
                Button("Open Mokun", action: openMokun)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .hero))
                    .keyboardShortcut(.defaultAction)
            } else {
                Button("Add a model") { model.go(to: .model) }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .hero))
                    .keyboardShortcut(.defaultAction)
                Button("Open Mokun", action: openMokun)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .hero))
            }
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: - Summary

    private var summary: some View {
        let rows = model.summary(apiService: apiService)
        return VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                summaryRow(row)
                if index < rows.count - 1 {
                    Divider().overlay(MokunTheme.borderSoft).padding(.horizontal, 16)
                }
            }
        }
        .onboardingPanel()
    }

    private func summaryRow(_ row: OnboardingSummaryRow) -> some View {
        HStack(spacing: 12) {
            ZStack {
                Circle().fill(row.isConfigured ? MokunTheme.success : row.step == .model ? MokunTheme.warningSoft : MokunTheme.border)
                if row.isConfigured {
                    MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.tiny, weight: .bold)
                        .foregroundStyle(MokunTheme.windowBackground)
                } else if row.step == .model {
                    MokunSymbolImage(name: "exclamationmark", pointSize: MokunIconSize.tiny, weight: .bold)
                        .foregroundStyle(MokunTheme.warning)
                }
            }
            .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
            .accessibilityHidden(true)
            Text(row.title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .frame(width: 112, alignment: .leading)
            Text(row.value)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(row.isConfigured ? MokunTheme.inkSecondary : row.step == .model ? MokunTheme.warning : MokunTheme.inkMuted)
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

    // MARK: - Starters

    private var starters: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Try one to start")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 12) { starterCards }
                VStack(spacing: 12) { starterCards }
            }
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
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    MokunSymbolImage(name: starter.surface.systemImage, pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.accent)
                    Text(starter.surface.label)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                }
                Text(starter.prompt)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .frame(minWidth: 160, idealWidth: 200, maxWidth: .infinity)
            .background(shape.fill(MokunTheme.panelBackground))
            .overlay(shape.strokeBorder(isHovered ? MokunTheme.border : MokunTheme.borderSoft, lineWidth: 1))
            .shadow(color: MokunTheme.shadowInk.opacity(isHovered ? 0.10 : 0.04), radius: isHovered ? 12 : 4, y: isHovered ? 6 : 2)
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
        .accessibilityLabel("\(starter.surface.label): \(starter.prompt)")
    }
}
