import SwiftUI

struct ToolDetailRow: View {
    let message: StoreMessage
    var isGenerating: Bool = false
    var activeToolName: String? = nil
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(\.chatFontSize) private var fontSize
    @AppStorage(MokunDefaultsKey.rightInspectorSelectedTab) private var inspectorTabRaw = MokunDefaultsKey.Default.rightInspectorSelectedTab
    @State private var rawExpanded = false

    private var isActive: Bool {
        guard isGenerating, message.toolOutcome == nil else { return false }
        guard let toolName = message.toolName?.lowercased() else { return false }
        let active = activeToolName?.lowercased() ?? ""
        return !active.isEmpty && active == toolName
    }

    private var isFailed: Bool { message.isError == true }
    private var isPartial: Bool { message.toolOutcome?.status == "ok_partial" }
    private var presentation: ToolActivityPresentation { toolActivityPresentation(for: message) }
    private var diffPreview: ToolDiffPreviewData? {
        ToolDiffPreviewData.parse(
            toolName: message.toolName,
            text: message.text,
            structuredDiff: message.presentation?.diff
        )
    }
    private var filePath: String? { fileToolRelativePath(for: message) }
    private var showsOpenInEditor: Bool { filePath != nil && !isFailed && !isActive }
    private var showsRunLogLink: Bool { isFailed }

    var body: some View {
        if let diffPreview {
            VStack(alignment: .leading, spacing: 6) {
                compactActivityLine
                ToolDiffPreview(preview: diffPreview)
                    .padding(.leading, 16)
                rawOutputDisclosure
            }
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                compactActivityLine
                rawOutputDisclosure
            }
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var compactActivityLine: some View {
        HStack(alignment: .top, spacing: 8) {
            if isActive {
                MokunSpinner(size: .mini, tint: MokunTheme.accent)
                    .frame(width: 10, height: 13)
            } else if isFailed {
                Image(systemName: "xmark.circle.fill")
                    .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4)))
                    .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.strong))
                    .frame(width: 10, height: 13)
                    .mokunStatus(.failed)
            } else if isPartial {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4)))
                    .foregroundStyle(MokunTheme.warning)
                    .frame(width: 10, height: 13)
                    .mokunStatus(.warning)
            } else {
                MokunSymbolImage(
                    name: presentation.icon,
                    pointSize: MokunIconSize.chat(fontSize, offset: -4)
                )
                    .foregroundStyle(MokunTheme.railInk)
                    .frame(width: 10, height: 13)
            }

            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(presentation.title)
                        .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                        .foregroundStyle(isActive ? MokunTheme.railInk : isFailed ? MokunTheme.danger.opacity(MokunOpacity.nearSolid) : MokunTheme.railInk)
                        .lineLimit(1)
                        .truncationMode(.middle)

                    if let diffPreview {
                        DiffStatBadges(additions: diffPreview.additions, deletions: diffPreview.deletions)
                    } else if let mp = message.presentation {
                        DiffStatBadges(additions: mp.additions ?? 0, deletions: mp.deletions ?? 0)
                    }

                    Text(presentation.status)
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .foregroundStyle(isFailed ? MokunTheme.danger.opacity(MokunOpacity.strong) : isPartial ? MokunTheme.warning : MokunTheme.railInk)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 1)
                        .background(
                            Capsule()
                                .fill(isFailed ? MokunTheme.danger.opacity(MokunOpacity.hoverFill) : isPartial ? MokunTheme.warningSoft.opacity(MokunOpacity.faint) : MokunTheme.panelBackground.opacity(MokunOpacity.faint))
                        )

                    if showsOpenInEditor {
                        Button(action: openInEditor) {
                            Text("Open in editor")
                                .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                        }
                        .buttonStyle(.plain)
                    }

                    if showsRunLogLink {
                        Button(action: showInRunLog) {
                            Text("Show in run log")
                                .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                        }
                        .buttonStyle(.plain)
                    }
                }

                HStack(spacing: 6) {
                    if !presentation.subtitle.isEmpty {
                        Text(presentation.subtitle)
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.railInk)
                            .lineLimit(1)
                    }
                    if !presentation.detail.isEmpty {
                        if !presentation.subtitle.isEmpty {
                            Text("·")
                                .font(MokunType.chrome(MokunType.sectionLabel))
                                .foregroundStyle(MokunTheme.railInk.opacity(MokunOpacity.dimmed))
                        }
                        Text(presentation.detail)
                            .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                            .foregroundStyle(MokunTheme.railInk)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func openInEditor() {
        guard let workspaceRoot = apiService.scope?.workspaceRoot,
              let filePath,
              !workspaceRoot.isEmpty else { return }
        editorStore.openFile(workspaceRoot: workspaceRoot, relativePath: filePath)
    }

    private func showInRunLog() {
        inspectorTabRaw = InspectorTab.background.rawValue
    }

    @ViewBuilder
    private var rawOutputDisclosure: some View {
        if !presentation.rawOutput.isEmpty || message.toolOutcome?.fidelity != nil {
            VStack(alignment: .leading, spacing: 4) {
                if let fidelity = message.toolOutcome?.fidelity {
                    let dropped = fidelity.dropped.map { "\($0.what): \($0.why)" }.joined(separator: " · ")
                    Text(dropped.isEmpty ? String(localized: "Output was normalized before delivery.") : dropped)
                        .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.warning)
                        .padding(.leading, 20)
                }
                if !presentation.rawOutput.isEmpty {
                Button {
                    withAnimation(MokunMotion.standard) {
                        rawExpanded.toggle()
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                            .rotationEffect(.degrees(rawExpanded ? 90 : 0))
                            .accessibilityHidden(true)
                        Text("Raw output")
                            .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
                    }
                    .foregroundStyle(MokunTheme.railInk.opacity(MokunOpacity.strong))
                }
                .buttonStyle(.plain)
                .padding(.leading, 20)

                if rawExpanded {
                    Text(presentation.rawOutput)
                        .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                        .foregroundStyle(MokunTheme.railInk)
                        .textSelection(.enabled)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
                        )
                        .padding(.leading, 20)
                        .transition(RailReveal())
                }
                }
            }
        }
    }
}
