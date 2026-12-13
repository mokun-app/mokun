import Foundation
import SwiftUI

/// One MCP server row for the chat composer picker (LibreChat-style list).
struct ChatComposerMcpEntry: Identifiable, Equatable {
    let serverId: String
    let toolCount: Int
    /// Bridge currently has tools from this server.
    let isConnected: Bool
    /// Server is enabled in mcp.json (may still be disconnected).
    let isConfigEnabled: Bool

    var id: String { serverId }

    var statusLabel: String {
        if isConnected {
            return toolCount > 0
                ? String(localized: "\(toolCount) tools · connected")
                : String(localized: "Connected")
        }
        if !isConfigEnabled {
            return String(localized: "Disabled in connector settings")
        }
        if toolCount > 0 {
            return String(localized: "\(toolCount) tools · not connected")
        }
        return String(localized: "Not connected")
    }
}

enum ChatComposerMcpCatalog {
    /// Merge mcp.json config with live tool diagnostics so the picker always
    /// lists configured servers — not only ones that already exposed tools.
    static func build(
        configured: [McpServerInfo],
        diagnostics: ToolDiagnostics?,
        pinnedChatServers: Set<String>,
        surfaceMode: MokunSurfaceMode
    ) -> [ChatComposerMcpEntry] {
        let connected = Set(diagnostics?.mcpConnectedServerNames ?? [])
        let catalogById = Dictionary(
            (diagnostics?.mcpServerCatalog ?? []).map { ($0.serverId, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        let diagServers = Dictionary(
            (diagnostics?.mcpServers ?? []).map { ($0.name, $0) },
            uniquingKeysWith: { first, _ in first }
        )

        let surfaceFiltered = configured.filter { isAvailable($0, on: surfaceMode) }
        var byId: [String: ChatComposerMcpEntry] = [:]

        for server in surfaceFiltered {
            let tools = catalogById[server.name]?.toolCount
                ?? diagServers[server.name]?.toolCount
                ?? 0
            byId[server.name] = ChatComposerMcpEntry(
                serverId: server.name,
                toolCount: tools,
                isConnected: connected.contains(server.name) || (catalogById[server.name]?.loaded ?? false),
                isConfigEnabled: server.enabled
            )
        }

        let extraIds = pinnedChatServers
            .union(connected)
            .union(catalogById.keys)
            .union(Set(diagnostics?.mcpConfiguredServerNames ?? []))
        for id in extraIds where byId[id] == nil {
            let tools = catalogById[id]?.toolCount ?? diagServers[id]?.toolCount ?? 0
            byId[id] = ChatComposerMcpEntry(
                serverId: id,
                toolCount: tools,
                isConnected: connected.contains(id) || (catalogById[id]?.loaded ?? false),
                isConfigEnabled: true
            )
        }

        return byId.values
            .filter(\.isConfigEnabled)
            .sorted { $0.serverId.localizedCaseInsensitiveCompare($1.serverId) == .orderedAscending }
    }

    static func displayName(for serverId: String) -> String {
        let cleaned = serverId
            .replacingOccurrences(of: "-", with: " ")
            .replacingOccurrences(of: "_", with: " ")
        let words = cleaned.split(separator: " ").map { word -> String in
            let lower = word.lowercased()
            if lower == "mcp" { return "MCP" }
            return word.prefix(1).uppercased() + word.dropFirst()
        }
        let result = words.joined(separator: " ")
        return result.isEmpty ? serverId : result
    }

    private static func isAvailable(_ server: McpServerInfo, on mode: MokunSurfaceMode) -> Bool {
        if server.isCodeOnlyBundled, mode == .chat { return false }
        guard let surfaces = server.surfaces, !surfaces.isEmpty else { return true }
        return surfaces.contains(mode.rawValue)
    }
}

// MARK: - Popover chrome (Button + popover, not Menu)

/// macOS Tahoe `Menu` + `.borderlessButton` rewrites custom label chrome (tint,
/// size), so composer pickers are a plain `Button` + `.popover`.
/// A panel opened from another panel passes `heading` + `onBack`: the header
/// then leads with a back chevron, so the way out is not a click outside.
struct ComposerPopoverScaffold<Content: View>: View {
    var title: String? = nil
    var heading: String? = nil
    var onBack: (() -> Void)? = nil
    var footerTitle: String? = nil
    var onFooter: (() -> Void)? = nil
    var width: CGFloat = 280
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let heading, let onBack {
                HStack(spacing: 6) {
                    Button(action: onBack) {
                        MokunSymbolImage(name: "chevron.left", pointSize: MokunIconSize.inline, weight: .semibold)
                    }
                    .buttonStyle(MokunIconButtonStyle(size: MokunControlSize.miniIcon, cornerRadius: MokunRadius.row))
                    .help("Back")
                    .accessibilityLabel("Back")
                    Text(heading)
                        .font(MokunTheme.chromeFont(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                }
                .padding(.leading, -4)
            }
            if let title {
                Text(title)
                    .font(MokunTheme.chromeFont(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }

            content()

            if let footerTitle, let onFooter {
                Divider()
                Button(action: onFooter) {
                    Label(footerTitle, systemImage: "gearshape")
                        .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                        .foregroundStyle(MokunTheme.accent)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(12)
        .frame(width: width, alignment: .leading)
        .background(MokunTheme.panelBackground)
    }
}

struct ComposerSkillsPopover: View {
    let skills: [SkillState]
    let onInvoke: (String) -> Void

    var body: some View {
        if skills.isEmpty {
            MokunEmptyState(compact: "No skills installed")
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(skills) { skill in
                        Button {
                            onInvoke(skill.id)
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: MokunSymbol.skill)
                                    .font(MokunType.glyph(MokunIconSize.toolbar, weight: .semibold))
                                    .foregroundStyle(MokunTheme.inkMuted)
                                    .frame(width: 18)
                                    .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(skill.name)
                                        .font(MokunTheme.chromeFont(MokunType.body, weight: .medium))
                                        .foregroundStyle(MokunTheme.ink)
                                    Text(skill.description.isEmpty ? String(localized: "No description") : skill.description)
                                        .font(MokunTheme.chromeFont(MokunType.caption))
                                        .foregroundStyle(MokunTheme.inkMuted)
                                        .lineLimit(2)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(.vertical, 6)
                            .padding(.horizontal, 8)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(maxHeight: 280)
        }
    }
}

struct ComposerMcpPopover: View {
    let servers: [ChatComposerMcpEntry]
    let pinned: Set<String>
    let onToggle: (String) -> Void

    var body: some View {
        if servers.isEmpty {
            MokunEmptyState(compact: "No connectors enabled in settings. Enable them there to use them in this chat.")
                .fixedSize(horizontal: false, vertical: true)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(servers) { server in
                        let on = pinned.contains(server.serverId)
                        Button {
                            onToggle(server.serverId)
                        } label: {
                            HStack(spacing: 10) {
                                if on {
                                    MokunCheckBadge(label: String(localized: "On", comment: "Toggle state")).frame(width: 18)
                                } else {
                                    Image(systemName: "circle")
                                        .font(MokunType.glyph(MokunIconSize.toolbar, weight: .semibold))
                                        .foregroundStyle(MokunTheme.inkMuted)
                                        .frame(width: 18)
                                        .accessibilityHidden(true)
                                }
                                Circle()
                                    .fill(
                                        server.isConnected
                                            ? MokunTheme.success
                                            : (server.isConfigEnabled ? MokunTheme.accent : MokunTheme.inkMuted)
                                    )
                                    .frame(width: 7, height: 7)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(ChatComposerMcpCatalog.displayName(for: server.serverId))
                                        .font(MokunTheme.chromeFont(MokunType.body, weight: .medium))
                                        .foregroundStyle(MokunTheme.ink)
                                    Text(server.statusLabel)
                                        .font(MokunTheme.chromeFont(MokunType.caption))
                                        .foregroundStyle(MokunTheme.inkMuted)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(.vertical, 6)
                            .padding(.horizontal, 8)
                            .background(
                                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                    .fill(on ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(maxHeight: 280)
        }
    }
}

// MARK: - Models / reliability / thinking (same row chrome as tools)

/// Menu row for themed popovers (composer "+", sidebar Customize): a muted
/// icon tile, title, optional subtitle, count badge and drill-in chevron.
/// Only the active row takes the accent.
struct ComposerMenuRow: View {
    let icon: String
    let title: String
    var subtitle: String? = nil
    var badge: String? = nil
    var isActive = false
    var showsChevron = false
    let action: () -> Void

    @State private var isHovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: icon, pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
                    .frame(width: MokunControlSize.regularIcon, height: MokunControlSize.regularIcon)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                            .fill(isActive ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid))
                    )
                VStack(alignment: .leading, spacing: 1) {
                    Text(title)
                        .font(MokunTheme.chromeFont(MokunType.body, weight: isActive ? .semibold : .medium))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    if let subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(MokunTheme.chromeFont(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                }
                Spacer(minLength: 6)
                if let badge {
                    Text(badge)
                        .font(MokunType.chrome(MokunType.badge, weight: .bold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 6)
                        .frame(height: 18)
                        .background(Capsule().fill(MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid)))
                }
                if isActive {
                    Image(systemName: "checkmark")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .bold))
                        .foregroundStyle(MokunTheme.accent)
                        .accessibilityHidden(true)
                } else if showsChevron {
                    Image(systemName: "chevron.right")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 6)
            .padding(.horizontal, 6)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                    .fill(isHovering || isActive ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .accessibilityLabel(subtitle.map { "\(title), \($0)" } ?? title)
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}

struct ComposerPickerRow: View {
    /// Inset of the row's content from the popover edge; content placed
    /// between rows (a labelled control) uses the same inset to line up.
    static let contentInset: CGFloat = 8

    let selected: Bool
    let icon: String
    let title: String
    var subtitle: String? = nil
    /// A long id wraps onto a second line rather than losing its middle.
    var titleLines: Int = 1
    /// The model id under a readable title (monospace); the facts line is the last, quietest line.
    var idLine: String? = nil
    var factsLine: String? = nil
    var destructive: Bool = false
    /// The model's provider has no working key: listed, greyed, not selectable.
    var isPaused: Bool = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                leadingMark
                VStack(alignment: .leading, spacing: 1) {
                    Text(title)
                        .font(MokunTheme.chromeFont(MokunType.body, weight: .medium))
                        .foregroundStyle(destructive ? MokunTheme.danger : MokunTheme.ink)
                        .lineLimit(titleLines)
                        .truncationMode(titleLines > 1 ? .tail : .middle)
                        .fixedSize(horizontal: false, vertical: true)
                    if let idLine {
                        Text(idLine)
                            .font(MokunType.mono(MokunType.monoCaption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    if let subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(MokunTheme.chromeFont(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                    }
                    if let factsLine {
                        Text(factsLine)
                            .font(MokunTheme.chromeFont(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 6)
            .padding(.horizontal, Self.contentInset)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(selected ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isPaused)
        .opacity(isPaused ? MokunOpacity.dimmed : 1)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder private var leadingMark: some View {
        if selected {
            MokunCheckBadge().frame(width: 18)
        } else {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.toolbar, weight: .semibold)
                .foregroundStyle(iconColor)
                .frame(width: 18)
        }
    }

    private var iconColor: Color {
        if destructive { return MokunTheme.danger }
        return MokunTheme.inkMuted
    }
}

struct ComposerModelsPopover: View {
    let groups: [ProviderModelGroup]
    let liveProvider: String
    let liveModel: String
    /// Providers whose key or sign-in is gone (`connectedProviders`); a snapshot's `paused` per model says the same.
    var pausedProviders: Set<String> = []
    let onSelect: (String, String) -> Void

    var body: some View {
        if groups.isEmpty {
            MokunEmptyState(compact: "No models in the catalog yet. Check models in Providers to show them here.")
        } else {
            ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(groups) { group in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(group.providerName)
                                .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .padding(.horizontal, 8)
                            ForEach(group.models) { entry in
                                let selected = liveProvider == entry.provider && liveModel == entry.model
                                let paused = pausedProviders.contains(group.providerId) || group.choices[entry.model]?.paused != nil
                                let text = ModelRowText(model: entry.model, choice: group.choices[entry.model], isPaused: paused)
                                ComposerPickerRow(
                                    selected: selected,
                                    icon: "cpu",
                                    title: text.title,
                                    subtitle: nil,
                                    titleLines: 2,
                                    idLine: text.idLine,
                                    factsLine: text.factsLine,
                                    isPaused: paused
                                ) {
                                    onSelect(entry.provider, entry.model)
                                }
                                .id(entry.id)
                            }
                        }
                    }
                }
            }
            .onAppear {
                if let own = groups.flatMap(\.models).first(where: { $0.provider == liveProvider && $0.model == liveModel }) {
                    proxy.scrollTo(own.id, anchor: .center)
                }
            }
            }
            .frame(maxHeight: 280)
        }
    }

    /// A model id as people read it: its last path segment without the
    /// weights file's extension (`…/Qwen3.6-35B-A3B-Q4_K_M.gguf` →
    /// `Qwen3.6-35B-A3B-Q4_K_M`). The quantization stays: two picks must
    /// never read alike.
    nonisolated static func displayName(_ model: String) -> String {
        var name = model
        if let slash = name.lastIndex(of: "/") {
            name = String(name[name.index(after: slash)...])
        }
        for suffix in [".gguf", ".safetensors"] where name.lowercased().hasSuffix(suffix) && name.count > suffix.count {
            name = String(name.dropLast(suffix.count))
        }
        return name.isEmpty ? model : name
    }
}

/// What one model row of the picker says, from the id and the runtime's optional facts for it.
struct ModelRowText: Equatable {
    let title: String
    /// The id under the readable name; nil when the id itself is the title.
    let idLine: String?
    let factsLine: String?

    init(model: String, choice: WireModelChoice?, isPaused: Bool = false, locale: Locale = ComposerContextPopover.displayLocale()) {
        let shown = ComposerModelsPopover.displayName(model)
        if let name = choice?.displayName?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
            title = name
            idLine = model
        } else {
            title = shown
            idLine = nil
        }
        var facts: [String] = []
        if isPaused { facts.append(String(localized: "Needs key", comment: "Model picker: the provider has no working key, so the model cannot be picked")) }
        if let tokens = choice?.contextTokens, tokens > 0 {
            facts.append(String(localized: "\(ComposerContextPopover.compactNumber(tokens, locale: locale)) context", comment: "Model picker: context window, e.g. 16K context"))
        }
        if choice?.hosting == "local" { facts.append(String(localized: "Local")) }
        if choice?.loaded == false { facts.append(String(localized: "Not loaded")) }
        factsLine = facts.isEmpty ? nil : facts.joined(separator: " · ")
    }
}

enum ChatThinkingPickerChrome {
    /// The level as the composer chip names it; a model whose thinking is fixed reads "Fixed".
    static func chipLabel(mode: String, levels: [ChatThinkingLevel], controllable: Bool) -> String {
        guard controllable else { return String(localized: "Fixed") }
        if let match = levels.first(where: { $0.id == mode }) { return match.label }
        switch mode {
        case "fast", "off", "none": return String(localized: "Off")
        case "deep", "high", "xhigh", "max": return String(localized: "Deep")
        case "on": return String(localized: "On")
        case "low": return String(localized: "Low")
        case "medium": return String(localized: "Medium")
        case "minimal": return String(localized: "Minimal")
        default: return String(localized: "Auto")
        }
    }

    static func subtitle(_ mode: String) -> String {
        switch mode {
        case "auto": return String(localized: "Mokun decides when deeper reasoning helps")
        case "fast", "off", "none": return String(localized: "Skip extended reasoning for quicker replies")
        case "deep", "high", "xhigh", "max": return String(localized: "Prefer thorough reasoning before answering")
        case "on": return String(localized: "Keep thinking enabled")
        case "low", "minimal": return String(localized: "Light reasoning effort")
        case "medium": return String(localized: "Balanced reasoning effort")
        default: return String(localized: "Provider thinking level")
        }
    }

    static func icon(_ mode: String) -> String {
        switch mode {
        case "fast", "off", "none": return "bolt.fill"
        case "deep", "high", "xhigh", "max": return "brain"
        case "low", "minimal": return "gauge.with.dots.needle.33percent"
        case "medium": return "gauge.with.dots.needle.50percent"
        case "on": return "lightbulb.fill"
        default: return "wand.and.stars"
        }
    }
}
