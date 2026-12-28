// Views/Onboarding/OnboardingView.swift
// First-run onboarding in a fixed window: seven steps behind a named step strip, a footer bar with Back, a
// hint and the step's one button. It replaces the start screen while it is open (`MokunApp` `rootView`)
// and hands over to it when it ends.

import SwiftUI

struct OnboardingView: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects

    @State private var model: OnboardingViewModel

    /// `previewModel` lets previews and snapshots start from a prepared state.
    init(previewModel: OnboardingViewModel? = nil) {
        _model = State(initialValue: previewModel ?? OnboardingViewModel())
    }

    var body: some View {
        ZStack {
            ZStack {
                VStack(spacing: 0) {
                    if model.step != .welcome { OnboardingStepStrip(step: model.step) }
                    stepContent
                    if showsFooter { footer }
                }
                // Disabled, not just unhittable: the Continue key equivalent must not answer Return in the dialog.
                .disabled(model.keyRequest != nil)
                .accessibilityHidden(model.keyRequest != nil)
            }
            // The strip and the welcome's paper reach up behind the title bar.
            .ignoresSafeArea(.container, edges: .top)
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
        .background(OnboardingWindowLock())
        .task { await connect() }
        // Finding a model for this Mac takes half a minute: it starts while the welcome is on screen.
        .onChange(of: model.link, initial: true) { _, link in
            if link == .ready { model.localModels.prepare(apiService) }
        }
        .followsLocalModels(model.localModels, providers: model.providers)
        .onChange(of: model.step) { _, step in
            if step == .ready { OnboardingPresentation.markCompleted() }
        }
        .onDisappear { Task { await model.flush(apiService: apiService) } }
    }

    private func connect() async {
        await model.connectRuntime(runtimeManager: runtimeManager, apiService: apiService, chatProjects: chatProjects)
    }

    // MARK: - Footer

    /// The import's own screens carry their buttons; the footer belongs to its first screen.
    private var showsFooter: Bool {
        model.step != .welcome && (model.step != .bring || model.importFlow.stage == .chooser)
    }

    private var footer: some View {
        OnboardingFooterBar(hint: model.step.hint, hintHasLock: model.step.hintHasLock, back: { model.goBack() }) {
            footerButton
        }
    }

    /// One button: "Skip for now" until the step has something chosen, then "Continue"; the last step opens the app.
    @ViewBuilder
    private var footerButton: some View {
        if model.step == .ready {
            Button("Open Mokun") { OnboardingLauncher.openMokun(appState: appState) }
                .buttonStyle(MokunPrimaryButtonStyle(size: .regular))
                .keyboardShortcut(.defaultAction)
        } else if model.progress(apiService: apiService).isSatisfied(model.step) {
            Button("Continue") { model.advance() }
                .buttonStyle(MokunPrimaryButtonStyle(size: .regular))
                .keyboardShortcut(.defaultAction)
        } else {
            Button("Skip for now") { model.advance() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
        }
    }

    // MARK: - Steps

    private var stepContent: some View {
        ZStack {
            switch model.step {
            case .welcome: OnboardingWelcomeStep(model: model)
            case .model: OnboardingModelStep(model: model, retry: { Task { await connect() } })
            case .bring: OnboardingBringStep(model: model, retry: { Task { await connect() } })
            case .connect: OnboardingConnectStep(model: model, retry: { Task { await connect() } })
            case .you: OnboardingYouStep(model: model, retry: { Task { await connect() } })
            case .terminal: OnboardingTerminalStep(command: model.terminalCommand)
            case .ready: OnboardingReadyStep(model: model)
            }
        }
        .id(model.step)
        .transition(stepTransition)
        .frame(maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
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
