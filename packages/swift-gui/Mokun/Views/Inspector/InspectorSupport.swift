import SwiftUI

enum RightInspectorMetrics {
    /// Air above the header inside the card; the card itself starts at `ShellCardMetrics.top`.
    static let cardContentTopInset: CGFloat = 6
    /// The header row: the open slot's name on the left, the slot buttons on the right.
    static let headerHeight: CGFloat = 44
    static let headerInset: CGFloat = 14
    static let slotButtonSize: CGFloat = 28
    static let slotButtonGap: CGFloat = 2
    /// The running count at a slot button's bottom-right corner: a bold digit on a small panel-colored backing.
    static let countSize: CGFloat = 11
    static let countBackingHeight: CGFloat = 15
    static let countBackingRadius: CGFloat = 5
    /// Width of the collapsed inspector rail beside a companion or in a narrow window.
    static let railWidth: CGFloat = 48
}

struct InspectorStatRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(spacing: 10) {
            Text(label)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
            Spacer()
            Text(value)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }
}

struct InspectorMeterRow: View {
    let label: String
    let value: String
    let ratio: Double
    /// The runtime's `critical` usage level: danger tint.
    var isCritical = false
    /// Set when the limit is a guess: warning tint, and the note as hover help.
    var assumedNote: String? = nil

    private var fill: Color {
        if isCritical { return MokunTheme.danger.opacity(MokunOpacity.strong) }
        return assumedNote == nil ? MokunTheme.accent : MokunTheme.warning
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            InspectorStatRow(label: label, value: assumedNote == nil ? value : String(localized: "\(value) (assumed)"))
            GeometryReader { proxy in
                Capsule()
                    .fill(MokunTheme.panelMuted.opacity(MokunOpacity.strong))
                    .overlay(alignment: .leading) {
                        Capsule()
                            .fill(fill)
                            .frame(width: max(6, proxy.size.width * min(max(ratio, 0), 1)))
                    }
            }
            .frame(height: 5)
        }
        .help(assumedNote ?? "")
    }
}

struct InspectorPathView: View {
    let path: String

    var body: some View {
        Text(path.nilIfEmpty ?? String(localized: "No project"))
            .font(MokunType.mono(MokunType.monoCaption, weight: .medium))
            .foregroundStyle(MokunTheme.inkMuted)
            .lineLimit(2)
            .truncationMode(.middle)
            .textSelection(.enabled)
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
    }
}

struct InspectorLoadingState: View {
    let text: String

    var body: some View {
        MokunInlineSkeleton(text: .verbatim(text))
    }
}

/// Loading state for a canvas pane: a page-shaped skeleton centered in the pane.
struct CanvasLoadingState: View {
    let text: String

    var body: some View {
        MokunPageSkeleton(caption: .verbatim(text))
    }
}

struct InspectorPillButton: View {
    let title: String
    let systemImage: String
    var role: ButtonRole?
    /// Set by `InspectorActionRow` when the labeled row does not fit.
    var iconOnly = false
    let action: () -> Void

    var body: some View {
        Button(role: role, action: action) {
            Group {
                if iconOnly {
                    MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                        .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
                } else {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 6) {
                            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                            Text(title)
                                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                                .lineLimit(1)
                                .fixedSize()
                        }
                        MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                            .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
                    }
                }
            }
            .foregroundStyle(role == .destructive ? MokunTheme.danger.opacity(MokunOpacity.nearSolid) : MokunTheme.inkSecondary)
            .padding(.horizontal, 8)
            .frame(height: MokunControlSize.compactPill)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            )
        }
        .buttonStyle(.plain)
        .help(title)
        .accessibilityLabel(title)
    }
}

/// A row of inspector actions that stays on one line: every button labeled
/// when the row fits, every button icon-only otherwise — never a wrapped label.
struct InspectorActionRow: View {
    struct Action: Identifiable {
        let title: String
        let systemImage: String
        let perform: () -> Void
        var id: String { title }
    }

    let actions: [Action]

    var body: some View {
        ViewThatFits(in: .horizontal) {
            row(iconOnly: false)
            row(iconOnly: true)
        }
    }

    private func row(iconOnly: Bool) -> some View {
        HStack(spacing: 8) {
            ForEach(actions) { action in
                InspectorPillButton(
                    title: action.title,
                    systemImage: action.systemImage,
                    iconOnly: iconOnly,
                    action: action.perform
                )
                .fixedSize()
            }
        }
    }
}

/// Written once by the drain queue, read after the group's `wait()`.
private final class DrainedPipe: @unchecked Sendable {
    var data = Data()
}

/// Lets a cancelled `InspectorProcess.run` terminate the child it started.
private final class CancellableProcess: @unchecked Sendable {
    private let lock = NSLock()
    private var process: Process?
    private var cancelled = false

    func attach(_ process: Process) {
        lock.lock()
        defer { lock.unlock() }
        self.process = process
        if cancelled { process.terminate() }
    }

    func cancel() {
        lock.lock()
        defer { lock.unlock() }
        cancelled = true
        if process?.isRunning == true { process?.terminate() }
    }
}

enum InspectorProcess {
    static func run(
        _ executable: String,
        _ arguments: [String],
        cwd: String? = nil,
        treatExitOneAsSuccess: Bool = false
    ) async throws -> (output: String, status: Int32) {
        let handle = CancellableProcess()
        let task = Task.detached(priority: .utility) {
            try runBlocking(executable, arguments, cwd: cwd, treatExitOneAsSuccess: treatExitOneAsSuccess, handle: handle)
        }
        // A cancelled caller (a superseded reload) ends the child instead of
        // leaving its `git status` to run to completion unobserved.
        return try await withTaskCancellationHandler {
            try await task.value
        } onCancel: {
            handle.cancel()
            task.cancel()
        }
    }

    /// Synchronous: `DispatchGroup.wait` is unavailable in an async context.
    private static func runBlocking(
        _ executable: String,
        _ arguments: [String],
        cwd: String?,
        treatExitOneAsSuccess: Bool,
        handle: CancellableProcess
    ) throws -> (output: String, status: Int32) {
        do {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: executable)
            process.arguments = arguments
            if let cwd {
                process.currentDirectoryURL = URL(fileURLWithPath: cwd)
            }

            let output = Pipe()
            let error = Pipe()
            process.standardOutput = output
            process.standardError = error

            try process.run()
            handle.attach(process)

            // Both pipes drain while the child runs: past the pipe buffer
            // (~64 KB) an unread pipe blocks the child, and a wait that
            // precedes the reads never returns.
            let errorBox = DrainedPipe()
            let errorDrain = DispatchGroup()
            errorDrain.enter()
            DispatchQueue.global(qos: .utility).async {
                errorBox.data = error.fileHandleForReading.readDataToEndOfFile()
                errorDrain.leave()
            }
            let outputData = output.fileHandleForReading.readDataToEndOfFile()
            errorDrain.wait()
            process.waitUntilExit()

            let outputText = String(decoding: outputData, as: UTF8.self)
            let errorText = String(decoding: errorBox.data, as: UTF8.self)
            let status = process.terminationStatus
            if status == 0 || (treatExitOneAsSuccess && status == 1) {
                return (outputText, status)
            }

            throw NSError(
                domain: "MokunInspectorProcess",
                code: Int(status),
                userInfo: [NSLocalizedDescriptionKey: errorText.nilIfEmpty ?? String(localized: "Command failed")]
            )
        }
    }
}

extension String {
    /// Stops at the first visible character — unlike `trimmingCharacters(...).isEmpty`,
    /// which copies the whole string (a 100k-char stream, several times per patch).
    var containsNonWhitespace: Bool {
        contains { !$0.isWhitespace }
    }

    var nilIfEmpty: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}

extension Array where Element == String {
    func shellQuoted() -> String {
        map { value in
            "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
        }
        .joined(separator: " ")
    }
}

