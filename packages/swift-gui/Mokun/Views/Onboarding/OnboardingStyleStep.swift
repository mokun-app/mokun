// Views/Onboarding/OnboardingStyleStep.swift
// Steps 4 and 5: answer style with a live sample, and about-you. Both lay out
// the controls Settings › Personalization uses; only the saving differs.

import SwiftUI

/// The values the two steps edit, saved after a short pause in the model.
private struct PersonalizationBinding {
    @MainActor static func make(_ model: OnboardingViewModel, _ apiService: MokunAPIService) -> Binding<PersonalizationValues> {
        Binding(get: { model.personalization }, set: { model.update($0, apiService: apiService) })
    }
}

struct OnboardingStyleStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let values = PersonalizationBinding.make(model, apiService)
        ScrollView(.vertical, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 24) {
                OnboardingStepHeader(
                    title: String(localized: "How should Mokun answer?"),
                    subtitle: String(localized: "Pick a length and a tone — the preview shows the same answer. This adds to Mokun's own instructions; it never replaces them.")
                )
                OnboardingRuntimeNotice(link: model.link, retry: retry)
                if let failure = model.saveFailure {
                    OnboardingFootnote(systemImage: "exclamationmark.triangle", text: String(localized: "Could not save — \(failure)"))
                }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 16) {
                        controls(values).frame(minWidth: 400, idealWidth: 440, maxWidth: .infinity)
                        PersonalizationPreviewCard(values: values.wrappedValue).frame(minWidth: 280, idealWidth: 360, maxWidth: .infinity)
                    }
                    VStack(spacing: 16) {
                        controls(values)
                        PersonalizationPreviewCard(values: values.wrappedValue)
                    }
                }
            }
            .frame(maxWidth: OnboardingMetrics.columnWidth)
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 8)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity)
        }
        .disabled(model.link != .ready)
    }

    private func controls(_ values: Binding<PersonalizationValues>) -> some View {
        SettingsCard { personalizationStyleRows(values) }
    }
}

struct OnboardingAboutStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let values = PersonalizationBinding.make(model, apiService)
        ScrollView(.vertical, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 16) {
                OnboardingStepHeader(
                    title: String(localized: "Tell Mokun about you"),
                    subtitle: String(localized: "Optional. Mokun reads this in every chat, on top of its own instructions. Change it any time in Settings › Personalization.")
                )
                OnboardingRuntimeNotice(link: model.link, retry: retry)
                if let failure = model.saveFailure {
                    OnboardingFootnote(systemImage: "exclamationmark.triangle", text: String(localized: "Could not save — \(failure)"))
                }
                SettingsCard {
                    personalizationTextRows(values)
                    PersonalizationMemoryRow(values: values)
                }
                OnboardingFootnote(
                    systemImage: "lock",
                    text: String(localized: "Stored on this Mac. With a cloud model it is sent along with your messages.")
                )
            }
            .frame(maxWidth: OnboardingMetrics.columnWidth)
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 8)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity)
        }
        .disabled(model.link != .ready)
    }
}
