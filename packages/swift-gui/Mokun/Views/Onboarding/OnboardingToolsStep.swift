// Views/Onboarding/OnboardingToolsStep.swift
// Step 4: the large, rarely needed tools (the runtime's onboarding choices) with
// one switch each; Settings › Active tools has every single tool. A switched-off
// tool is still fetched when a chat needs it.

import SwiftUI

struct OnboardingToolsStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 16) {
                OnboardingStepHeader(
                    title: String(localized: "Turn off tools you rarely need"),
                    subtitle: String(localized: "With every message, Mokun tells the model how each of its tools works. These are the largest. Turning off one you rarely need makes every message shorter, so answers start sooner, most of all with a model on this Mac. Nothing is lost: the first time a chat needs it, Mokun fetches it, which takes a moment longer once.")
                )
                OnboardingRuntimeNotice(link: model.link, retry: retry)
                if let failure = model.saveFailure {
                    OnboardingFootnote(systemImage: "exclamationmark.triangle", text: String(localized: "Could not save — \(failure)"))
                }
                groups
                OnboardingFootnote(
                    systemImage: "slider.horizontal.3",
                    text: String(localized: "Turn single tools on or off any time in Settings › Active tools.")
                )
            }
            .frame(maxWidth: OnboardingMetrics.columnWidth)
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 8)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity)
        }
        .disabled(model.link != .ready)
        .task(id: model.link) {
            if model.link == .ready { model.activeTools.load(apiService) }
        }
    }

    @ViewBuilder
    private var groups: some View {
        if let choices = model.activeTools.catalog?.onboarding {
            SettingsCard {
                ForEach(choices) { group in
                    SettingsToggleRow(
                        title: ActiveToolsSettingsModel.groupTitle(group),
                        detail: ActiveToolsSettingsModel.groupSummary(group),
                        isOn: Binding(
                            get: { ActiveToolsSettingsModel.isGroupOn(group, disabled: model.disabledTools) },
                            set: { model.switchToolGroup(group, on: $0, apiService: apiService) }
                        )
                    )
                }
            }
        } else if let failure = model.activeTools.failure {
            OnboardingFootnote(systemImage: "exclamationmark.triangle", text: failure)
        } else if model.link == .ready {
            MokunSpinner()
        }
    }
}
