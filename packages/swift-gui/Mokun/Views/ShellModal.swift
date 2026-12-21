import SwiftUI

/// Settings, sub-agent details, the design-system import and the image lightbox as a
/// centered dialog over the dimmed, blurred shell.
/// Close paths: ✕ button, Esc, or a click on the backdrop. The design-system
/// import dialog is the exception while it runs: the import cannot be
/// cancelled, so nothing but its end closes it.
struct ShellModalHost: View {
    @Environment(MokunAppState.self) private var appState
    let designStore: DesignTabStore

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                if let modal = appState.presentedModal {
                    // The dim and blur come from `ShellBackdrop` in `ContentView`; this layer takes the click.
                    Color.clear
                        .mokunDismissScrim { requestDismiss(modal) }

                    let size = ShellModalMetrics.size(for: modal, window: proxy.size)
                    content(for: modal)
                        .shellSurfaceTransition(String(describing: modal))
                        .frame(width: size.width, height: size.height)
                        .modifier(ShellModalCard(isCard: modal.drawsCard))
                        .background {
                            Button("") { requestDismiss(modal) }
                                .keyboardShortcut(.cancelAction)
                                .mokunShortcutCarrier()
                        }
                        .accessibilityAddTraits(.isModal)
                        .transition(.scale(scale: 0.97).combined(with: .opacity))
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .ignoresSafeArea()
        .animation(MokunMotion.standard, value: appState.presentedModal == nil)
    }

    @ViewBuilder
    private func content(for modal: ShellModal) -> some View {
        switch modal {
        case .settings:
            SettingsView(onClose: appState.dismissModal)
                .environment(designStore)
        case .subAgent(let startMessageId):
            SubAgentDetailView(startMessageId: startMessageId, onClose: appState.dismissModal)
        case .designImport:
            DesignImportDialog(store: designStore)
        case .image(let path):
            ShellImageLightbox(path: path, onClose: appState.dismissModal)
        }
    }

    /// Backdrop click and Esc. A finished or failed import closes through the
    /// store, which lets the shell hide the dialog; a running one stays.
    private func requestDismiss(_ modal: ShellModal) {
        guard modal == .designImport else { return appState.dismissModal() }
        if !designStore.isImporting { designStore.dismissImport() }
    }
}

/// What sits behind every dialog, sheet, palette and lightbox: `MokunTheme.scrim` over the content
/// blurred by the generated `MokunBackdrop.blurRadius`. The window's shell takes it while
/// `MokunAppState.dimsShell`; a dialog hosted inside a smaller area (onboarding, a browser
/// prompt) applies it to that area. No other view draws the scrim or a blur behind a dialog.
extension View {
    func shellBackdrop(isActive: Bool) -> some View {
        modifier(ShellBackdrop(isActive: isActive))
    }

    func holdsShellBackdrop(_ isOpen: Bool) -> some View {
        modifier(ShellBackdropHold(isOpen: isOpen))
    }

    /// `.sheet` plus the shell backdrop behind it: a native sheet is its own window and dims nothing.
    func mokunSheet<Content: View>(
        isPresented: Binding<Bool>,
        onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping () -> Content
    ) -> some View {
        sheet(isPresented: isPresented, onDismiss: onDismiss, content: content)
            .holdsShellBackdrop(isPresented.wrappedValue)
    }

    func mokunSheet<Item: Identifiable, Content: View>(
        item: Binding<Item?>,
        onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping (Item) -> Content
    ) -> some View {
        sheet(item: item, onDismiss: onDismiss, content: content)
            .holdsShellBackdrop(item.wrappedValue != nil)
    }
}

struct ShellBackdrop: ViewModifier {
    let isActive: Bool

    func body(content: Content) -> some View {
        content
            .blur(radius: isActive ? MokunBackdrop.blurRadius : 0)
            .overlay {
                MokunTheme.scrim
                    .ignoresSafeArea()
                    .opacity(isActive ? 1 : 0)
                    .allowsHitTesting(false)
            }
            .animation(MokunMotion.standard, value: isActive)
    }
}

/// Tells the shell a dialog hosted outside it (a native sheet, the ⌘P palette) is open, for as long as it is.
private struct ShellBackdropHold: ViewModifier {
    let isOpen: Bool
    // Optional: a sheet may be hosted by a window without the shell (previews, tests).
    @Environment(MokunAppState.self) private var appState: MokunAppState?
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .onChange(of: isOpen, initial: true) { _, open in appState?.holdBackdrop(id, open) }
            .onDisappear { appState?.holdBackdrop(id, false) }
    }
}

enum ShellModalMetrics {
    static let cornerRadius: CGFloat = 16
    static let maximumHeight: CGFloat = 880
    /// Sub-agent details read as a focused sheet, not a settings window.
    static let detailMaximumSize = CGSize(width: 720, height: 680)
    /// The import dialog is a status card, not a window.
    static let importSize = CGSize(width: 420, height: 312)
    static let horizontalMargin: CGFloat = 48
    static let verticalMargin: CGFloat = 40
    static let sidebarWidth: CGFloat = 244
    /// Detail-column inset shared by the header and the pane content.
    static let contentInset: CGFloat = MokunHeaderMetrics.pageInset
    /// Settings is as wide as its content: sidebar, the reading column and the
    /// close button's gutter. Wider, the extra width would only be a blank strip.
    static let settingsMaximumWidth: CGFloat =
        sidebarWidth + contentInset + SettingsMetrics.pageMaxWidth + MokunHeaderMetrics.pageTrailingInset

    static func width(forWindowWidth windowWidth: CGFloat) -> CGFloat {
        max(0, windowWidth - horizontalMargin * 2)
    }

    static func height(forWindowHeight windowHeight: CGFloat) -> CGFloat {
        max(0, min(maximumHeight, windowHeight - verticalMargin * 2))
    }

    static func size(for modal: ShellModal, window: CGSize) -> CGSize {
        let full = CGSize(width: width(forWindowWidth: window.width), height: height(forWindowHeight: window.height))
        switch modal {
        case .subAgent:
            return CGSize(
                width: min(detailMaximumSize.width, full.width),
                height: min(detailMaximumSize.height, full.height)
            )
        case .designImport:
            return CGSize(width: min(importSize.width, full.width), height: min(importSize.height, full.height))
        case .image:
            // The picture may use the whole window inside the margins.
            return CGSize(width: full.width, height: max(0, window.height - verticalMargin * 2))
        case .settings:
            return CGSize(width: min(settingsMaximumWidth, full.width), height: full.height)
        }
    }
}

extension ShellModal {
    /// Dialogs sit on a window-like card; the image lightbox shows the picture alone.
    var drawsCard: Bool {
        if case .image = self { return false }
        return true
    }
}

/// The card around a dialog: the bright window sheet (`windowBackground`, as on Tauri), continuous corners, hairline, shadow.
struct ShellModalCard: ViewModifier {
    let isCard: Bool

    func body(content: Content) -> some View {
        if isCard {
            content
                .shellSheetBackground()
                .clipShape(RoundedRectangle(cornerRadius: ShellModalMetrics.cornerRadius, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: ShellModalMetrics.cornerRadius, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
                .mokunElevation(.modal)
        } else {
            content
        }
    }
}

// MARK: - Shared dialog chrome

/// Left navigation column: optional leading accessory (search), group label, rows.
struct ShellModalSidebar<Accessory: View, Rows: View>: View {
    let label: String?
    @ViewBuilder let accessory: () -> Accessory
    @ViewBuilder let rows: () -> Rows

    init(
        label: String?,
        @ViewBuilder accessory: @escaping () -> Accessory,
        @ViewBuilder rows: @escaping () -> Rows
    ) {
        self.label = label
        self.accessory = accessory
        self.rows = rows
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            accessory()
                .padding(.horizontal, 14)
                .padding(.bottom, 14)

            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    if let label {
                        ShellModalSidebarGroupLabel(title: label)
                    }
                    rows()
                }
                .padding(.horizontal, 10)
                .padding(.bottom, 12)
            }
        }
        .padding(.top, 16)
        .frame(width: ShellModalMetrics.sidebarWidth)
        .background(MokunTheme.sidebarBackground.opacity(MokunOpacity.strong))
        .overlay(alignment: .trailing) {
            Rectangle()
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed))
                .frame(width: 1)
        }
    }
}

extension ShellModalSidebar where Accessory == EmptyView {
    init(label: String?, @ViewBuilder rows: @escaping () -> Rows) {
        self.init(label: label, accessory: { EmptyView() }, rows: rows)
    }
}

/// The heading of one sidebar group; a second group inside `rows` takes `topInset`.
struct ShellModalSidebarGroupLabel: View {
    let title: String
    var topInset: CGFloat = 0

    var body: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.body, weight: .medium))
            .foregroundStyle(MokunTheme.inkMuted)
            .lineLimit(1)
            // A long project name keeps its ends visible; the full label is the tooltip.
            .truncationMode(.middle)
            .help(title)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.top, topInset)
            .padding(.bottom, 6)
    }
}

struct ShellModalSidebarRow: View {
    let title: String
    let systemImage: String
    let isSelected: Bool
    var badgeCount: Int = 0
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .frame(width: 20)
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .regular))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 0)
                if badgeCount > 0 {
                    Text("\(badgeCount)")
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Capsule().fill(MokunTheme.chromeFill))
                }
            }
            .padding(.horizontal, 10)
            .frame(height: MokunControlSize.row)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(fill)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    @State private var isHovered = false

    /// The selected row takes `rowSelectedFill`; a soft muted fill on hover.
    private var fill: Color {
        if isSelected { return MokunTheme.sidebarSelectedFill }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : Color.clear
    }
}

struct ShellModalCloseButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: "xmark", pointSize: MokunIconSize.toolbar, weight: .medium)
        }
        .buttonStyle(MokunIconButtonStyle(size: 32, cornerRadius: MokunRadius.tile))
        .help("Close (Esc)")
        .accessibilityLabel("Close")
        .padding(.top, 14)
        .padding(.trailing, 16)
    }
}
