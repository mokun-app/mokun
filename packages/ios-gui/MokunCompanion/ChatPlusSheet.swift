import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// What a "+" sheet entry asks the chat to do once the sheet is gone: a picker cannot open on top of it.
enum ChatPlusAction: Equatable {
    case photo, camera, file, commands
    /// The full-auto confirmation: a dialog cannot open on top of the sheet either.
    case confirmFullAuto
}

/// The pushed pages of the "+" sheet.
enum ChatPlusRoute: Hashable {
    case thinking, approvals, model, tools
}

enum ChatPlusSummary {
    /// Built-in capability groups plus the MCP servers switched on for the project.
    static func toolsOn(catalogCount: Int, enabledServers: Int) -> Int { catalogCount + enabledServers }
}

/// The "+" sheet: three attach tiles, then this chat's settings as rows. Every row pushes the existing
/// control; the commands row hands back to the chat, which presents its command picker.
struct ChatPlusSheet: View {
    let projectId: String
    let projectName: String
    let workspaceRoot: String?
    let enabledServerCount: Int
    let approvalMode: CompanionApprovalMode?
    let onSelectApproval: (CompanionApprovalMode) -> Void
    let choose: (ChatPlusAction) -> Void
    @EnvironmentObject var api: CompanionAPI
    @State private var path: [ChatPlusRoute] = []

    private var catalog: [ChatToolCatalogEntry] { api.state.toolDiagnostics?.chatToolCatalog ?? [] }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(spacing: CompanionSpace.s20) {
                    HStack(spacing: CompanionSpace.s12) {
                        tile("photo.on.rectangle", String(localized: "Photo"), .photo)
                        tile("camera", String(localized: "Camera"), .camera, available: CameraPicker.isAvailable)
                        tile("doc", String(localized: "File"), .file)
                    }
                    VStack(spacing: CompanionSpace.s0) {
                        routeRow(String(localized: "Thinking"), thinkingValue, .thinking, enabled: api.state.chatThinkingCapabilities?.isControllable ?? false)
                        routeRow(String(localized: "Approvals"), approvalMode?.label ?? "", .approvals, enabled: approvalMode != nil)
                        routeRow(String(localized: "Model"), api.state.activeModelName ?? "", .model, enabled: !api.state.modelGroups.isEmpty)
                        routeRow(String(localized: "Connectors"), toolsValue, .tools, enabled: true)
                        commandsRow
                    }
                }
                .padding(.horizontal, CompanionSpace.s20)
                .padding(.top, CompanionSpace.s24)
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: ChatPlusRoute.self) { destination($0) }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var thinkingValue: String {
        ChatThinkingChoices.currentLabel(
            mode: api.chatThinkingMode, caps: api.state.chatThinkingCapabilities, effective: api.state.chatThinkingEffective)
    }

    private var toolsValue: String {
        let count = ChatPlusSummary.toolsOn(catalogCount: catalog.count, enabledServers: enabledServerCount)
        return String(localized: "\(count) on")
    }

    private func tile(_ symbol: String, _ title: String, _ action: ChatPlusAction, available: Bool = true) -> some View {
        Button {
            Haptics.tap()
            choose(action)
        } label: {
            VStack(spacing: CompanionSpace.s6) {
                Image(systemName: symbol).companionFont(CompanionTheme.chrome(CompanionIconSize.prominent))
                Text(title).companionFont(CompanionTheme.chrome(CompanionType.label))
            }
            .foregroundStyle(CompanionTheme.ink)
            .frame(maxWidth: .infinity)
            .padding(.vertical, CompanionSpace.s16)
            .background(CompanionTheme.chromeFill, in: RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(!available)
        .opacity(available ? 1 : CompanionOpacity.dimmed)
    }

    private func routeRow(_ title: String, _ value: String, _ route: ChatPlusRoute, enabled: Bool) -> some View {
        Button {
            Haptics.selection()
            path.append(route)
        } label: {
            rowLabel(title, value)
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : CompanionOpacity.dimmed)
    }

    private var commandsRow: some View {
        Button {
            Haptics.selection()
            choose(.commands)
        } label: {
            rowLabel(String(localized: "Commands"), "/", divider: false)
        }
        .buttonStyle(.plain)
    }

    private func rowLabel(_ title: String, _ value: String, divider: Bool = true) -> some View {
        VStack(spacing: CompanionSpace.s0) {
            HStack(spacing: CompanionSpace.s8) {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.ink)
                Spacer(minLength: CompanionSpace.s8)
                Text(value)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(1)
                Image(systemName: "chevron.right")
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            .padding(.vertical, CompanionSpace.s14)
            if divider { Divider() }
        }
        .contentShape(Rectangle())
    }

    /// The row of the active provider and model; a flat list (older Mac) carries no provider.
    private var activeModelRowId: String? {
        guard let model = api.state.activeModel else { return nil }
        let group = api.state.modelGroups.first {
            $0.models.contains(model)
                && CompanionModelChoices.isActive(provider: $0.provider, model: model, activeProvider: api.state.activeProvider, activeModel: model)
        }
        return group.map { CompanionModelChoices.rowId(provider: $0.provider, model: model) }
    }

    @ViewBuilder
    private func destination(_ route: ChatPlusRoute) -> some View {
        switch route {
        case .thinking:
            ChatPlusChoiceList(
                title: String(localized: "Thinking"),
                choices: ChatThinkingChoices.choices(api.state.chatThinkingCapabilities).map {
                    ChatPlusChoice(id: $0.id, label: $0.label, systemImage: $0.systemImage, enabled: $0.enabled)
                },
                selection: ChatThinkingChoices.effectiveMode(
                    api.chatThinkingMode, caps: api.state.chatThinkingCapabilities, effective: api.state.chatThinkingEffective)
            ) { id in Task { await api.setThinkingMode(id) } }
        case .approvals:
            ChatPlusChoiceList(
                title: String(localized: "Approvals"),
                choices: CompanionApprovalMode.allCases.map {
                    ChatPlusChoice(id: $0.rawValue, label: $0.label, systemImage: $0.systemImage, enabled: true)
                },
                selection: approvalMode?.rawValue
            ) { id in CompanionApprovalMode(rawValue: id).map(onSelectApproval) }
        case .model:
            ChatPlusChoiceList(
                title: String(localized: "Model"),
                choices: api.state.modelGroups.flatMap { group in
                    group.models.map { model in
                        let pause = group.paused[model]
                        return ChatPlusChoice(
                            id: CompanionModelChoices.rowId(provider: group.provider, model: model),
                            label: group.name(of: model), systemImage: nil, enabled: true, section: group.label,
                            pausedReason: pause?.reason, pausedLabel: pause?.accessibilityLabel(model: group.name(of: model))
                        )
                    }
                },
                selection: activeModelRowId,
                footer: String(localized: "Providers and keys are managed in Mokun on your Mac.")
            ) { id in
                let pick = CompanionModelChoices.parseRowId(id)
                Task { await api.setModel(pick.model, provider: pick.provider) }
            }
        case .tools:
            McpPickerView(projectId: projectId, projectName: projectName, workspaceRoot: workspaceRoot, catalog: catalog)
                .navigationTitle("Connectors")
                .navigationBarTitleDisplayMode(.inline)
        }
    }
}

/// The photo library and file pickers of the composer; the "+" sheet opens them after it has gone.
struct ChatAttachmentPickers: ViewModifier {
    @Binding var showPhotos: Bool
    @Binding var photoItems: [PhotosPickerItem]
    @Binding var showFiles: Bool
    let onFiles: (Result<[URL], Error>) -> Void

    func body(content: Content) -> some View {
        content
            .photosPicker(
                isPresented: $showPhotos,
                selection: $photoItems,
                maxSelectionCount: CompanionAttachmentLimits.maxPerMessage,
                matching: .images
            )
            .fileImporter(
                isPresented: $showFiles,
                // `.item` admits anything; the runtime classifies by content.
                allowedContentTypes: [.item],
                allowsMultipleSelection: true,
                onCompletion: onFiles
            )
    }
}
