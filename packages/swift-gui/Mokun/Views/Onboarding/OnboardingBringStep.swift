// Views/Onboarding/OnboardingBringStep.swift
// Step 3: bring memories, chats and projects over from another assistant. The screens are the
// import flow's; this step only gives it the runtime link and says where to go afterwards.

import SwiftUI

struct OnboardingBringStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        VStack(spacing: 0) {
            if model.link != .ready {
                OnboardingRuntimeNotice(link: model.link, retry: retry)
                    .padding(.horizontal, OnboardingMetrics.stepInset)
                    .padding(.top, 20)
            }
            ImportFlowView(model: model.importFlow, horizontalInset: OnboardingMetrics.stepInset, topInset: model.link == .ready ? 32 : 16)
                .disabled(model.link != .ready)
        }
        .onAppear { wire() }
    }

    private func wire() {
        model.importFlow.onFinished = { [weak model] outcome in
            model?.importCommitted(outcome, apiService: apiService)
        }
    }
}
