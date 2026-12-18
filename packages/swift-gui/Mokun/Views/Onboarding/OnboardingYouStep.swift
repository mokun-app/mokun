// Views/Onboarding/OnboardingYouStep.swift
// Step 5: what Mokun should call you, how it answers and what it should know about you, with a live
// preview. The controls are the ones Settings › Personalization lays out; only the saving differs
// (a short pause after typing, in the onboarding model).

import SwiftUI

struct OnboardingYouStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.chatFontSize) private var chatFontSize

    var body: some View {
        let values = Binding(get: { model.personalization }, set: { model.update($0, apiService: apiService) })
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Make Mokun yours"),
                subtitle: String(localized: "All optional. This adds to Mokun's own instructions; it never replaces them.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            if let failure = model.saveFailure {
                OnboardingFootnote(systemImage: "exclamationmark.triangle", text: String(localized: "Could not save — \(failure)"))
            }
            HStack(alignment: .top, spacing: 24) {
                controls(values).frame(maxWidth: .infinity)
                PersonalizationPreviewCard(values: values.wrappedValue)
                    // The sample answer stays small enough for the step to fit its window.
                    .environment(\.chatFontSize, min(chatFontSize, 15))
                    .frame(width: 380)
            }
            .disabled(model.link != .ready)
        }
        .onboardingContentArea()
    }

    private func controls(_ values: Binding<PersonalizationValues>) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            field(String(localized: "Your name")) {
                TextField(
                    String(localized: "Your first name", comment: "Placeholder of the preferred-name field"),
                    text: Binding(
                        get: { values.wrappedValue.preferredName },
                        set: { values.wrappedValue.preferredName = PersonalizationValues.clampedName($0) }
                    )
                )
                .settingsTextFieldChrome()
            }
            HStack(alignment: .top, spacing: 14) {
                field(String(localized: "Answer length")) {
                    segments(
                        AnswerLength.allCases.map { SettingsSegmentOption(value: $0, label: $0.label) },
                        selection: values.length
                    )
                }
                field(SettingsRowLabel.tone.title) {
                    segments(
                        AnswerTone.allCases.map { SettingsSegmentOption(value: $0, label: $0.label) },
                        selection: values.tone
                    )
                }
            }
            personalizationAboutArea(values, title: String(localized: "About you"))
        }
    }

    private func field<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func segments<Value: Hashable>(_ options: [SettingsSegmentOption<Value>], selection: Binding<Value?>) -> some View {
        MokunSegmentedControl(
            segments: options.map { .init(value: Optional($0.value), title: .verbatim($0.label), help: .verbatim($0.label)) },
            selection: selection.wrappedValue,
            scale: .settings,
            fillsWidth: true
        ) { selection.wrappedValue = $0 }
    }
}
