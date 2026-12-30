import AppKit
import SwiftUI

/// "Have it built as an app": which code project builds the design — a recent code
/// folder (the one the Code tab opens first leads) or a folder picked on this
/// Mac. Return continues with the highlighted row, Esc cancels, the arrow keys
/// move. The runtime's refusal stays here; the window closes once the Code tab
/// opens. State lives in `DesignTabStore.handoffPicker`.
struct DesignHandoffPickerSheet: View {
    let store: DesignTabStore
    let onConfirm: (URL) -> Void

    @FocusState private var listFocused: Bool

    private var picker: DesignHandoffPicker? { store.handoffPicker }
    private var isBusy: Bool { store.isPreparingHandoff }

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "chevron.left.forwardslash.chevron.right",
            title: String(localized: "Have it built as an app"),
            minWidth: 460,
            minHeight: 360
        ) {
            Text("Choose the code project that should build this design. Mokun puts the designs, the design system and a HANDOFF.md into it.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            targetList
            if let error = picker?.error {
                Text(error)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } footer: {
            Button("Choose folder…") { chooseFolder() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(isBusy)
            Spacer()
            if isBusy { MokunSpinner() }
            Button("Cancel") { store.closeHandoffPicker() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
                .disabled(isBusy)
            Button("Continue") { confirmSelection() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(picker?.selectedTarget == nil || isBusy)
        }
        .interactiveDismissDisabled(isBusy)
        .onExitCommand { store.closeHandoffPicker() }
        .mokunFocusOnAppear { listFocused = true }
    }

    @ViewBuilder
    private var targetList: some View {
        let targets = picker?.targets ?? []
        if targets.isEmpty {
            Text("No recent code projects yet. Choose a folder.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(targets) { target in
                    ComposerPickerRow(
                        selected: target.path == picker?.selection,
                        icon: "folder",
                        title: target.name,
                        subtitle: target.isCurrent ? String(localized: "Open in the Code tab · \(target.displayPath)") : target.displayPath
                    ) {
                        store.handoffPicker?.selection = target.path
                        listFocused = true
                    }
                    .help(target.path)
                }
            }
            .disabled(isBusy)
            .focusable()
            .focused($listFocused)
            .focusEffectDisabled()
            .onKeyPress(.upArrow) { move(-1) }
            .onKeyPress(.downArrow) { move(1) }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Code projects")
        }
    }

    private func move(_ delta: Int) -> KeyPress.Result {
        guard !isBusy else { return .ignored }
        store.handoffPicker?.moveSelection(by: delta)
        return .handled
    }

    private func confirmSelection() {
        guard !isBusy, let target = picker?.selectedTarget else { return }
        onConfirm(URL(fileURLWithPath: target.path, isDirectory: true))
    }

    /// Picking a folder is the choice (a new folder can be made in the panel).
    private func chooseFolder() {
        Task {
            guard let url = await Self.runFolderPanel() else { return }
            onConfirm(url)
        }
    }

    static func runFolderPanel() async -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = true
        panel.message = String(localized: "Choose the code project for this design")
        panel.prompt = String(localized: "Continue")
        return await withCheckedContinuation { continuation in
            panel.begin { response in
                continuation.resume(returning: response == .OK ? panel.url : nil)
            }
        }
    }
}
