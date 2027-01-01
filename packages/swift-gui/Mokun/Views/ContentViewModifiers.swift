import AppKit
import SwiftUI

// MARK: - ContentView ViewModifiers
// Splitting the body modifier chain into distinct ViewModifiers keeps each
// expression small so the Swift type checker can resolve types in bounded time.

struct ContentViewBanners: ViewModifier {
    var appState: MokunAppState
    var apiService: MokunAPIService
    var runtimeManager: RuntimeManager
    var vm: AppShellViewModel

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottomTrailing) {
                if let toast = appState.toast {
                    MokunToastBanner(message: toast) { appState.dismissToast() }
                        .transition(MokunToastBanner.transition)
                        .zIndex(200)
                }
            }
            .overlay(alignment: .bottom) { bottomBanner }
            .overlay { WorkspaceQuickOpenHost() }
            .overlay { GlobalSearchHost() }
            .animation(MokunMotion.standard, value: apiService.lastStateDecodeError != nil)
            .animation(MokunMotion.standard, value: runtimeManager.identityMismatch != nil)
            .animation(MokunMotion.fade, value: appState.toast?.id)
            .mokunAlert(
                "Runtime error",
                isPresented: Binding<Bool>(
                    get: { apiService.lastRuntimeError != nil },
                    set: { if !$0 { apiService.lastRuntimeError = nil } }
                )
            ) {
                Button("OK") { apiService.lastRuntimeError = nil }
            } message: {
                if let error = apiService.lastRuntimeError {
                    Text("[\(error.category)] \(error.message)")
                }
            }
    }

    @ViewBuilder
    private var bottomBanner: some View {
        if let decodeError = apiService.lastStateDecodeError {
            StateDecodeErrorNotice(
                message: decodeError,
                onRetry: { vm.refreshState(apiService: apiService) },
                onDismiss: { apiService.lastStateDecodeError = nil }
            )
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .zIndex(150)
        } else if let mismatch = runtimeManager.identityMismatch {
            StateDecodeErrorNotice(
                message: mismatch.bannerMessage,
                onRetry: { vm.relaunchRuntime(runtimeManager: runtimeManager) },
                onDismiss: { runtimeManager.identityMismatch = nil }
            )
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .zIndex(150)
        }
    }
}

struct ContentViewLifecycle: ViewModifier {
    var appState: MokunAppState
    var apiService: MokunAPIService
    var projectTrust: ProjectTrustViewModel
    var vm: AppShellViewModel
    @Binding var isCompactSidebarPresented: Bool
    let onRefreshProjectTrust: () -> Void
    let onChromeActivity: () -> Void
    let onDisappear: () -> Void

    func body(content: Content) -> some View {
        content
            .onAppear { onRefreshProjectTrust() }
            .onChange(of: apiService.isConnected) { _, connected in
                if connected { onRefreshProjectTrust() }
            }
            .onChange(of: apiService.currentState?.toolDiagnostics?.mcpMissingServerNames ?? []) { _, _ in
                // A repo server waiting for consent shows up as missing; ask for it now, not at the next launch.
                onRefreshProjectTrust()
            }
            .onChange(of: apiService.scope?.workspaceRoot) { _, newRoot in
                projectTrust.noteWorkspaceChanged(newRoot)
                onRefreshProjectTrust()
            }
            .onChange(of: apiService.transcriptFacts.messageCount) { _, _ in
                onChromeActivity()
            }
            .onChange(of: apiService.liveTurn.toolCallRecords) { _, _ in
                onChromeActivity()
            }
            .onChange(of: appState.presentedModal) { _, _ in
                isCompactSidebarPresented = false
            }
            .onDisappear { onDisappear() }
    }
}
