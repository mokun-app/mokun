// Views/Onboarding/OnboardingView.swift
// First-run onboarding, full window: eight steps with a step indicator, Back /
// Continue / Skip. It replaces the start screen while it is open (`MokunApp`
// `rootView`) and hands over to it when it ends.

import SwiftUI

struct OnboardingView: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(RecentProjectsStore.self) private var recentProjects

    @State private var model: OnboardingViewModel

    /// `previewModel` lets previews and snapshots start from a prepared state.
    init(previewModel: OnboardingViewModel? = nil) {
        _model = State(initialValue: previewModel ?? OnboardingViewModel())
    }

    var body: some View {
        ZStack {
            ZStack {
                VStack(spacing: 0) {
                    header
                    stepContent
                    if showsFooter { footer }
                }
                // Disabled, not just unhittable: the Continue key equivalent must not answer Return in the dialog.
                .disabled(model.keyRequest != nil)
                .accessibilityHidden(model.keyRequest != nil)
            }
            .shellBackdrop(isActive: model.keyRequest != nil)
            if let request = model.keyRequest {
                OnboardingKeyDialog(model: model, provider: request)
                    .transition(.opacity)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if let toast = appState.toast {
                MokunToastBanner(message: toast) { appState.dismissToast() }
                    .transition(MokunToastBanner.transition)
            }
        }
        .animation(MokunMotion.fade, value: appState.toast?.id)
        .animation(MokunMotion.standard, value: model.keyRequest?.id)
        .frame(minWidth: 520, minHeight: 460)
        .task { await connect() }
        .onChange(of: model.step) { _, step in
            if step == .ready { OnboardingPresentation.markCompleted() }
        }
        .onDisappear { Task { await model.flush(apiService: apiService) } }
    }

    private func connect() async {
        await model.connectRuntime(runtimeManager: runtimeManager, apiService: apiService, chatProjects: chatProjects)
    }

    // MARK: - Chrome

    private var header: some View {
        HStack {
            OnboardingStepIndicator(step: model.step)
            Spacer()
            if model.step == .welcome {
                skipButton(String(localized: "Skip setup")) { model.skipSetup() }
            } else if model.step.canSkip {
                skipButton(String(localized: "Skip for now")) { model.advance() }
            }
        }
        .padding(.horizontal, OnboardingMetrics.sideInset)
        .padding(.top, 20)
        .padding(.bottom, 8)
        .frame(minHeight: MokunControlSize.primaryButton)
    }

    /// The import's own screens carry their buttons; Back and Continue belong to its first screen.
    private var showsFooter: Bool {
        model.step.canSkip && (model.step != .bring || model.importFlow.stage == .chooser)
    }

    private func skipButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.plain)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkSecondary)
            .focusEffectDisabled()
    }

    private var footer: some View {
        HStack {
            Button("Back") { model.goBack() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .large))
            Spacer()
            Button("Continue") { model.advance() }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .keyboardShortcut(.defaultAction)
        }
        .frame(maxWidth: OnboardingMetrics.columnWidth)
        .padding(.horizontal, OnboardingMetrics.sideInset)
        .padding(.top, 12)
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity)
    }

    // MARK: - Steps

    private var stepContent: some View {
        ZStack {
            switch model.step {
            case .welcome: OnboardingWelcomeStep(model: model)
            case .model: OnboardingModelStep(model: model, retry: { Task { await connect() } })
            case .bring: OnboardingBringStep(model: model, retry: { Task { await connect() } })
            case .connectors: OnboardingConnectorsStep(model: model, retry: { Task { await connect() } })
            case .tools: OnboardingToolsStep(model: model, retry: { Task { await connect() } })
            case .style: OnboardingStyleStep(model: model, retry: { Task { await connect() } })
            case .about: OnboardingAboutStep(model: model, retry: { Task { await connect() } })
            case .ready: OnboardingReadyStep(model: model)
            }
        }
        .id(model.step)
        .transition(stepTransition)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .animation(MokunMotion.standard, value: model.step)
        .clipped()
    }

    private var stepTransition: AnyTransition {
        let travel: CGFloat = 28
        let enter = model.movesForward ? travel : -travel
        return .asymmetric(
            insertion: .offset(x: enter).combined(with: .opacity),
            removal: .offset(x: -enter).combined(with: .opacity)
        )
    }
}
