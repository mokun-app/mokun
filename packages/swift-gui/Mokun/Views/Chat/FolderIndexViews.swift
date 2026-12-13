import AppKit
import SwiftUI

/// The working folder's index state and transcription settings: progress and
/// stages while the folder is prepared, otherwise just the folder with its
/// transcription switch. Renders only the runtime's scalar.
struct FolderIndexDetails: View {
    let folder: String
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @State private var transcription = FolderTranscriptionModel()

    var body: some View {
        Group {
            if let presentation = apiService.folderIndexPresentation(for: folder) {
                FolderIndexPopover(presentation: presentation, folderPath: folder, transcription: transcription) { paused in
                    Task {
                        do {
                            try await apiService.setFolderIndexPaused(paused)
                        } catch {
                            await MainActor.run {
                                appState.showToast(
                                    paused
                                        ? String(localized: "Could not pause — \(error.localizedDescription)")
                                        : String(localized: "Could not resume — \(error.localizedDescription)"),
                                    isError: true
                                )
                            }
                        }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 14) {
                    FolderPopoverHeader(
                        systemImage: "folder",
                        title: (folder as NSString).lastPathComponent,
                        subtitle: folder
                    )
                    FolderTranscriptionSection(model: transcription)
                }
                .padding(16)
                .frame(width: 340)
            }
        }
        .onAppear { transcription.load(apiService) }
        .onDisappear { transcription.cancelPendingWork() }
    }
}

extension MokunAPIService {
    /// The runtime's index progress for the chat's folder, nil when it reports none.
    func folderIndexPresentation(for folder: String) -> FolderIndexPresentation? {
        workspace.folderIndexProgress.map { FolderIndexPresentation(progress: $0, folderPath: folder) }
    }
}

/// Thin progress ring with a state glyph (check / pause / warning).
struct FolderIndexRing: View {
    let fraction: Double
    let badge: FolderIndexPresentation.ChipBadge
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Circle().stroke(MokunTheme.accentFill.opacity(MokunOpacity.tintStrong), lineWidth: 2)
            Circle()
                .trim(from: 0, to: badge == .ready ? 1 : max(0.02, fraction))
                .stroke(ringColor, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(MokunMotion.standard, value: fraction)
            switch badge {
            case .ready:
                Image(systemName: "checkmark").font(MokunType.glyph(MokunIconSize.statusDot, weight: .heavy)).foregroundStyle(MokunTheme.accent)
                    .mokunStatus(.done)
            case .paused:
                Image(systemName: "pause.fill").font(MokunType.glyph(MokunIconSize.statusDot, weight: .heavy)).foregroundStyle(MokunTheme.inkMuted)
                    .mokunStatus(.stopped)
            case .warning:
                Image(systemName: "exclamationmark").font(MokunType.glyph(MokunIconSize.statusDot, weight: .heavy)).foregroundStyle(MokunTheme.warning)
                    .mokunStatus(.warning)
            case .percent:
                EmptyView()
            }
        }
        .frame(width: 14, height: 14)
    }

    private var ringColor: Color {
        switch badge {
        case .warning: return MokunTheme.warning
        case .paused: return MokunTheme.inkMuted
        default: return MokunTheme.accent
        }
    }
}

/// Details: overall progress + ETA, the stage pipeline, why it takes a while,
/// pause / resume, and files that could not be read.
struct FolderIndexPopover: View {
    let presentation: FolderIndexPresentation
    let folderPath: String
    let transcription: FolderTranscriptionModel
    let onPauseToggle: (Bool) -> Void
    @State private var showWhy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            FolderPopoverHeader(
                systemImage: headerIcon,
                title: presentation.title,
                subtitle: presentation.subtitle,
                tint: presentation.badge == .warning ? MokunTheme.warning : MokunTheme.accent
            )
            if presentation.canPause || presentation.badge != .ready {
                VStack(alignment: .leading, spacing: 6) {
                    FolderIndexBar(fraction: presentation.fraction, height: 5)
                        .accessibilityLabel("Overall progress")
                        .accessibilityValue("\(Int((presentation.fraction * 100).rounded(.down))) percent")
                    HStack {
                        Text("\(Int((presentation.fraction * 100).rounded(.down))) %").monospacedDigit()
                        Spacer()
                        if let eta = presentation.etaText { Text(eta) }
                    }
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                ForEach(presentation.stages) { stage in
                    FolderIndexStageRow(stage: stage)
                }
            }
            if let current = presentation.currentFile {
                Text(current)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .accessibilityLabel("Now reading \(current)")
            }
            if !presentation.skippedNotices.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(presentation.skippedNotices) { notice in
                        Label {
                            Text(notice.text).fixedSize(horizontal: false, vertical: true)
                        } icon: {
                            MokunSymbolImage(name: notice.systemImage, pointSize: MokunIconSize.tiny, weight: .semibold)
                        }
                    }
                }
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            }
            if let why = presentation.whyText {
                InspectorDisclosure(title: String(localized: "Why does this take a while?"), isExpanded: $showWhy) {
                    Text(why)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if !presentation.errors.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Label {
                        Text("\(presentation.errorCount) files could not be read")
                    } icon: {
                        MokunSymbolImage(name: "exclamationmark.triangle.fill", pointSize: MokunIconSize.tiny, weight: .semibold)
                    }
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.warning)
                    ForEach(Array(presentation.errors.enumerated()), id: \.offset) { _, error in
                        HStack(alignment: .center, spacing: 6) {
                            FolderIssueText(file: error.file, message: error.message, messageLines: 2)
                            Spacer(minLength: 4)
                            if !error.file.isEmpty {
                                MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open \(error.file)", size: 24) {
                                    NSWorkspace.shared.open(URL(fileURLWithPath: folderPath).appendingPathComponent(error.file))
                                }
                            }
                        }
                    }
                }
            }
            if !presentation.partials.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(presentation.partialCount) files were read partly")
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    ForEach(Array(presentation.partials.enumerated()), id: \.offset) { _, partial in
                        FolderIssueText(file: partial.file, message: partial.message, messageLines: 3)
                    }
                }
            }
            FolderTranscriptionSection(model: transcription)
            if presentation.canPause {
                HStack {
                    Spacer()
                    Button {
                        onPauseToggle(!presentation.isPaused)
                    } label: {
                        Label(presentation.isPaused ? String(localized: "Resume") : String(localized: "Pause"), systemImage: presentation.isPaused ? "play.fill" : "pause.fill")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
        }
        .padding(16)
        .frame(width: 340)
    }

    private var headerIcon: String {
        switch presentation.badge {
        case .ready: return "checkmark.circle"
        case .paused: return "pause.circle"
        case .warning: return "exclamationmark.triangle"
        case .percent: return "doc.text.magnifyingglass"
        }
    }
}

/// Icon tile + title + subtitle, the shared panel-header anatomy.
private struct FolderPopoverHeader: View {
    let systemImage: String
    let title: String
    let subtitle: String
    var tint: Color = MokunTheme.accent

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            MokunIconTile(systemImage: systemImage, tint: tint)
            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
                Text(subtitle)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(2)
                    .truncationMode(.middle)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// File name over the runtime's reason (unreadable or partly read files).
struct FolderIssueText: View {
    let file: String
    let message: String
    let messageLines: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(file.isEmpty ? String(localized: "Folder") : file)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            Text(message)
                .font(MokunType.chrome(MokunType.badge))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(messageLines)
        }
    }
}

/// Thin capsule progress bar on the accent (overall and per-stage progress).
struct FolderIndexBar: View {
    let fraction: Double
    var height: CGFloat = 3
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { proxy in
            Capsule()
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid))
                .overlay(alignment: .leading) {
                    Capsule()
                        .fill(MokunTheme.accent)
                        .frame(width: max(height, proxy.size.width * min(max(fraction, 0), 1)))
                }
        }
        .frame(height: height)
        .animation(MokunMotion.standard, value: fraction)
    }
}

/// The folder's recordings: how many, how long, and the opt-in to make them
/// searchable — only after a dialog that states the estimated time.
private struct FolderTranscriptionSection: View {
    let model: FolderTranscriptionModel
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let plan = model.plan, FolderTranscriptionModel.shows(plan) {
            @Bindable var model = model
            VStack(alignment: .leading, spacing: 6) {
                Label {
                    Text(FolderTranscriptionModel.summary(plan))
                } icon: {
                    MokunSymbolImage(name: "waveform", pointSize: MokunIconSize.tiny, weight: .semibold)
                        .foregroundStyle(MokunTheme.accent)
                }
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                Text(FolderTranscriptionModel.stateLine(plan))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                if let failure = model.failure {
                    Text(failure)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.warning)
                }
                HStack {
                    Spacer()
                    if plan.enabled {
                        Button("Stop transcribing") { model.setEnabled(false, apiService) }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .disabled(model.busy)
                            .opacity(model.busy ? 0.5 : 1)
                    } else if plan.available, plan.files > 0 {
                        Button("Make searchable…") { model.confirming = true }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .disabled(model.busy)
                            .opacity(model.busy ? 0.5 : 1)
                    }
                }
            }
            .mokunAlert("Transcribe recordings in this folder?", isPresented: $model.confirming) {
                Button("Transcribe") { model.setEnabled(true, apiService) }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(FolderTranscriptionModel.confirmMessage(plan))
            }
        }
    }
}

private struct FolderIndexStageRow: View {
    let stage: FolderIndexPresentation.StageRow

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Group {
                switch stage.state {
                case .done:
                    MokunCheckBadge(size: 14)
                case .active:
                    MokunSymbolImage(name: "circle.dotted.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.accent)
                        .mokunSymbolPulse()
                case .pending:
                    MokunSymbolImage(name: "circle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .frame(width: 16)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 4) {
                    Text(stage.title)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(stage.state == .pending ? MokunTheme.inkSecondary : MokunTheme.ink)
                    Spacer()
                    Text(stage.countText)
                        .foregroundStyle(MokunTheme.inkMuted)
                    if let duration = stage.durationText {
                        Text("· \(duration)")
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .font(MokunType.chrome(MokunType.badge, weight: .medium))
                .monospacedDigit()
                if stage.state == .active {
                    FolderIndexBar(fraction: stage.fraction)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(stage.title), \(stage.state == .done ? "done" : stage.state == .active ? "in progress" : "waiting"), \(stage.countText)")
    }
}
