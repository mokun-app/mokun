import SwiftUI

// The titlebar row over the shell's columns: the mode switch, the companion focus switch and the view toggles.
extension ContentView {
    /// Widest form first: the trailing group may only use the room beside the
    /// centered mode switcher, so it sheds its labels before the switcher does.
    func titlebarCenterAndTrailing(shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion) -> some View {
        ViewThatFits(in: .horizontal) {
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: false, compactModes: false)
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: true, compactModes: false)
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: true, compactModes: true)
        }
    }

    private func titlebarRow(
        shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion,
        compactFocus: Bool, compactModes: Bool
    ) -> some View {
        ShellTitlebarLayout {
            MokunModeSwitcher(selected: surface, iconOnly: compactModes) { selectSurface($0) }
            titlebarTrailing(shellLayout: shellLayout, split: split, companion: companion, compactFocus: compactFocus)
        }
    }

    /// The companion focus switch, then the quiet view group: browser, terminal, inspector.
    private func titlebarTrailing(
        shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion, compactFocus: Bool
    ) -> some View {
        let showsPanelToggle = supportsGenericInspector
        let showsTerminal = appState.surfaceMode.capabilities.showsTerminal
        return HStack(spacing: 8) {
            if split.presentation == .exclusive && !split.allowsSplit {
                ShellCompanionFocusSwitch(
                    companion: companion,
                    focus: split.showsChat ? .chat : .companion,
                    iconOnly: compactFocus
                ) { focus in
                    appState.companionFocus = focus
                }
            }
            if surface.showsBrowserToggle || showsTerminal || showsPanelToggle {
                ShellViewGroup {
                    if surface.showsBrowserToggle {
                        BrowserTitlebarToggle()
                    }
                    if showsTerminal {
                        ShellViewSegment(
                            systemImage: "terminal",
                            help: isTerminalVisible ? String(localized: "Hide terminal") : String(localized: "Show terminal"),
                            isSelected: isTerminalVisible
                        ) {
                            isTerminalVisible.toggle()
                        }
                    }
                    if supportsGenericInspector {
                        ShellViewSegment(
                            systemImage: "sidebar.trailing",
                            help: inspectorToggleHelp(columnShown: shellLayout.showsRightInspector),
                            isSelected: shellLayout.showsRightInspector
                        ) {
                            toggleInspectorForCurrentWindow()
                        }
                    }
                }
            }
        }
        .padding(.trailing, ShellTitlebarMetrics.trailingInset)
        .frame(height: MainShellLayout.titlebarHeight)
    }
}
