import MokunGUIKit
import SwiftUI
import AppKit
import PDFKit
import WebKit

struct ArtifactDetail: View {
    let artifact: InspectorArtifact
    /// The open Canvas already renders this file live next to the chat.
    var isShownInCanvas = false
    /// Keep (a chat's file) or Delete (a kept file); nil for uploads.
    var keepAction: ArtifactKeepAction? = nil
    /// Always in context / Remove from context for a project file; nil when the file cannot be one.
    var contextAction: ArtifactContextAction? = nil
    var onOpenInCanvas: ((InspectorArtifact) -> Void)? = nil

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @State private var showSource = false
    @State private var sourceText: String?
    @State private var sourceLoading = false
    /// A load for an artifact the user switched away from never writes its source.
    @State private var sourceSlot = LatestTaskSlot()
    @State private var showsDetails = false

    private var canToggleSource: Bool {
        switch artifact.kind {
        case .html, .code, .text: return true
        default: return false
        }
    }

    var body: some View {
        let metadata = artifact.metadata
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                header(metadata: metadata)
                MokunPanelStack {
                    if isShownInCanvas {
                        canvasNotice
                    } else {
                        previewSection
                    }
                    fileSection
                    detailsSection(metadata: metadata)
                }
            }
            .padding(14)
        }
        .onChange(of: artifact.id) { _, _ in
            showSource = false
            sourceText = nil
            sourceSlot.cancel()
            sourceLoading = false
        }
    }

    // MARK: - Header

    /// Same anatomy as the canvas header: kind tile, title, kind subtitle.
    private func header(metadata: ArtifactMetadata?) -> some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: artifact.kind.icon, tint: artifact.kind.tileTint)
            VStack(alignment: .leading, spacing: 1) {
                Text(metadata?.title.nilIfEmpty ?? artifact.displayName)
                    .mokunTier(.title)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(summaryLine(metadata: metadata))
                    .mokunTier(.detail)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if artifact.isKept {
                MokunChip(size: .compact) { Text(verbatim: (keepAction?.target ?? .project).stateTitle) }
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Canvas notice

    private var canvasNotice: some View {
        MokunPanelSection {
            MokunSectionHeader(title: String(localized: "Showing in Canvas"))
            Text("The live preview is open next to the chat.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            InspectorActionRow(actions: [
                .init(title: String(localized: "Show Canvas"), systemImage: "macwindow") {
                    appState.companionFocus = .companion
                },
                .init(title: String(localized: "Open in window"), systemImage: "arrow.up.left.and.arrow.down.right") {
                    ArtifactWindowManager.open(artifact: artifact, context: ArtifactPageContext(api: apiService))
                }
            ])
        }
    }

    // MARK: - Preview Section

    private var previewSection: some View {
        MokunPanelSection {
            MokunSectionHeader(title: showSource ? String(localized: "Source") : String(localized: "Preview")) {
                HStack(spacing: 2) {
                    if canToggleSource {
                        MokunSegmentedControl(
                            segments: [
                                .init(value: false, systemImage: "eye", help: "Preview"),
                                .init(value: true, systemImage: "chevron.left.forwardslash.chevron.right", help: "Source")
                            ],
                            selection: showSource
                        ) { wantsSource in
                            if wantsSource && sourceText == nil { loadSource() }
                            showSource = wantsSource
                        }
                    }
                    MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open in window") {
                        ArtifactWindowManager.open(artifact: artifact, context: ArtifactPageContext(api: apiService))
                    }
                    if CanvasRenderer.canOpen(path: artifact.path), let onOpenInCanvas {
                        MokunToolbarButton(systemImage: "macwindow", help: "Open in Canvas") {
                            onOpenInCanvas(artifact)
                        }
                    }
                }
            }

            if showSource {
                sourceView
            } else {
                ArtifactPreview(artifact: artifact)
            }
        }
    }

    @ViewBuilder
    private var sourceView: some View {
        if sourceLoading {
            InspectorLoadingState(text: String(localized: "Loading source"))
                .frame(height: 260)
        } else if let sourceText {
            ScrollView([.horizontal, .vertical], showsIndicators: true) {
                Text(sourceText)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(height: 300)
            .background(
                MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
                in: RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
            )
        } else {
            MokunEmptyState(systemImage: "doc.text", title: "Source unavailable", text: "Could not read the file.")
        }
    }

    // MARK: - File Section

    private var fileSection: some View {
        MokunPanelSection {
            MokunSectionHeader(title: String(localized: "File"))
            InspectorPathView(path: artifact.friendlyPath)
            InspectorActionRow(actions: fileActions)
            if let keepAction {
                keepSection(keepAction)
            }
            if let contextAction {
                contextSection(contextAction)
            }
        }
    }

    private func detailsSection(metadata: ArtifactMetadata?) -> some View {
        MokunPanelSection {
            MokunSectionHeader(
                title: String(localized: "Details"),
                isOpen: showsDetails,
                onToggle: { withAnimation(MokunMotion.standard) { showsDetails.toggle() } }
            )
            if showsDetails {
                if let metadata {
                    InspectorStatRow(label: String(localized: "Template"), value: metadata.template)
                }
                InspectorStatRow(label: String(localized: "Origin"), value: artifact.origin.label)
                InspectorStatRow(label: String(localized: "Created by"), value: artifact.source)
                if let metadata {
                    InspectorStatRow(label: String(localized: "Versions"), value: "\(metadata.versions.count)")
                    if let quality = metadata.quality {
                        InspectorStatRow(label: "QA", value: String(localized: "\(quality.score)% · \(quality.issueCount) issues"))
                    }
                    if let key = metadata.localStorageKey {
                        InspectorStatRow(label: String(localized: "Saved state"), value: key)
                    }
                }
            }
        }
    }

    private func keepSection(_ action: ArtifactKeepAction) -> some View {
        HStack(spacing: 8) {
            Text(keepCaption(for: action))
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            InspectorPillButton(
                title: action.shortTitle,
                systemImage: action.systemImage,
                role: action.isDestructive ? .destructive : nil,
                action: action.perform
            )
            .fixedSize()
            .disabled(!action.isEnabled)
            .opacity(action.isEnabled ? 1 : 0.5)
            .help(action.title)
        }
    }

    private func contextSection(_ action: ArtifactContextAction) -> some View {
        HStack(spacing: 8) {
            Text(artifact.inContext
                ? String(localized: "Every chat in this project knows this file.")
                : String(localized: "Add it to the project’s context so every chat in it knows this file."))
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            InspectorPillButton(title: action.shortTitle, systemImage: action.systemImage, action: action.perform)
                .fixedSize()
                .disabled(!action.isEnabled)
                .opacity(action.isEnabled ? 1 : 0.5)
                .help(action.title)
        }
    }

    private func keepCaption(for action: ArtifactKeepAction) -> String {
        switch action.kind {
        case .keep:
            return String(localized: "Save it to the project to make it available to every chat in it. It stays when this chat is deleted.")
        case .delete:
            return String(localized: "A file in the project belongs to it: every chat in it can open and edit this file, and it stays when this chat is deleted.")
        }
    }

    private func summaryLine(metadata: ArtifactMetadata?) -> String {
        var parts = [artifact.kind.label, artifact.sizeLabel]
        if let metadata { parts.append(String(localized: "Updated \(metadata.updatedLabel)")) }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private var fileActions: [InspectorActionRow.Action] {
        var actions: [InspectorActionRow.Action] = [
            .init(title: String(localized: "Open"), systemImage: "arrow.up.right.square") {
                ArtifactWindowManager.openInBrowser(artifact: artifact, api: apiService)
            },
            .init(title: String(localized: "Reveal"), systemImage: "folder") {
                NSWorkspace.shared.activateFileViewerSelecting([artifact.url])
            },
            .init(title: String(localized: "Copy path"), systemImage: "doc.on.doc") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(artifact.path, forType: .string)
            }
        ]
        if CanvasRenderer.canOpen(path: artifact.path), !isShownInCanvas, let onOpenInCanvas {
            actions.append(.init(title: "Canvas", systemImage: "macwindow") { onOpenInCanvas(artifact) })
        }
        return actions
    }

    // MARK: - Helpers

    private func loadSource() {
        guard sourceText == nil else { return }
        sourceLoading = true
        let url = artifact.url
        sourceSlot.start({ isCurrent in
            let text = await Task.detached(priority: .userInitiated) { ArtifactSourceText.load(from: url) }.value
            guard isCurrent() else { return }
            sourceText = text
        }, finally: { sourceLoading = false })
    }
}


/// Chevron disclosure in Mokun chrome type — the stock `DisclosureGroup`
/// renders system fonts and a system chevron inside Mokun cards.
struct InspectorDisclosure<Content: View>: View {
    let title: String
    @Binding var isExpanded: Bool
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(MokunMotion.standard) { isExpanded.toggle() }
            } label: {
                HStack(spacing: 6) {
                    MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.chevron, weight: .bold)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .rotationEffect(.degrees(isExpanded ? 90 : 0))
                    Text(title)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
            .accessibilityValue(isExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))

            if isExpanded {
                content()
                    .padding(.top, 6)
                    .transition(.opacity)
            }
        }
    }
}
