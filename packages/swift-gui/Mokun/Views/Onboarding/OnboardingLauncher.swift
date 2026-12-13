// Views/Onboarding/OnboardingLauncher.swift
// Leaving onboarding: into the start screen, or straight into a space with a
// starter prompt waiting in its composer. Spaces open through the same
// `ModeSwitchCoordinator` calls the start screen makes.

import AppKit
import SwiftUI

@MainActor
enum OnboardingLauncher {
    /// "Open Mokun": the start screen (or the running shell) takes over.
    static func openMokun(appState: MokunAppState) {
        conclude(appState: appState, surface: nil, prompt: nil)
    }

    /// Opens `surface`; `prompt` lands unsent in its composer (Code: in the start page's prompt box when no folder
    /// is remembered; the folder is chosen there, never in a dialog opened from here).
    static func start(
        _ surface: ClientSurface,
        prompt: String?,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore,
        recentProjects: RecentProjectsStore
    ) {
        // A running shell stays on screen while the switch lands.
        let keepsShell = runtimeManager.state == .running
        switch surface {
        case .code:
            guard let folder = ModeSwitchCoordinator.rememberedCodeWorkspace(appState: appState, recentProjects: recentProjects) else {
                do {
                    try ModeSwitchCoordinator.openCodeStart(
                        appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects,
                        draft: prompt, stopCurrentRuntime: keepsShell
                    )
                    conclude(appState: appState, surface: nil, prompt: nil)
                } catch {
                    runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
                }
                return
            }
            conclude(appState: appState, surface: surface, prompt: prompt)
            ModeSwitchCoordinator.launchCodeWorkspace(
                folder,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                stopCurrentRuntime: keepsShell
            )
        case .chat, .design:
            DesignTabStore.prepareLaunch(surface)
            do {
                try ModeSwitchCoordinator.launchActiveChatProject(
                    appState: appState,
                    runtimeManager: runtimeManager,
                    chatProjects: chatProjects,
                    stopCurrentRuntime: keepsShell
                )
                conclude(appState: appState, surface: surface, prompt: prompt)
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
            }
        }
    }

    /// Design has no chat composer on its start page: its prompt becomes the brief there.
    private static func conclude(appState: MokunAppState, surface: ClientSurface?, prompt: String?) {
        OnboardingPresentation.markCompleted()
        appState.pendingComposerPrefill = surface == .design ? nil : prompt
        appState.pendingDesignBrief = surface == .design ? prompt : nil
        appState.isOnboardingPresented = false
    }
}
