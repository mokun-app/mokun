import SwiftUI

// One owner for the chrome of every Settings and Customize pane (Tauri mirror:
// `features/settings/settings-controls.tsx` + `ui/primitives/SettingsPaneCard.tsx`).
//
//   SettingsPage            scroll column of sections, capped reading width
//   settingsSection(…)      section header above one rounded `SettingsCard`
//   SettingsCard            every subview becomes a row; hairlines between rows
//   SettingsRow             title + secondary description left, control right
//
// Panes write rows (`SettingsRow`, `SettingsToggleRow`, the `settings*Row`
// helpers, `settingsNote`) and never card chrome, row paddings or dividers.
// A note attaches to the row above it; `.settingsCardRole(.bare)` keeps a
// subview outside the card (an empty state, a nested list with its own rows).

struct SettingsSegmentOption<Value: Hashable>: Identifiable {
    let value: Value
    let label: String
    var id: Value { value }
}

enum SettingsMetrics {
    /// Reading width of a settings page (header and sections share it).
    static let pageMaxWidth: CGFloat = 760
    static let sectionSpacing: CGFloat = 32
    /// Row padding inside a card.
    static let rowInset: CGFloat = 16
    /// With the row's 36 pt minimum, every row is 56 pt: one control row and a
    /// title-over-detail row share the rhythm.
    static let rowVerticalInset: CGFloat = 10
    /// Text fields sit right of the row label at one width.
    static let fieldWidth: CGFloat = 300
}

// MARK: - Page

/// A settings / Customize pane body: sections stacked at one rhythm, capped at
/// `SettingsMetrics.pageMaxWidth`, leading-aligned under the pane header.
/// `scrolls: false` when the pane's own list scrolls below it (Customize); the
/// page then takes the width its host gives it so its card lines up with that list.
struct SettingsPage<Content: View>: View {
    var scrolls = true
    @ViewBuilder let content: () -> Content

    var body: some View {
        if scrolls {
            ScrollView {
                column
                    .padding(.top, 4)
                    .padding(.bottom, 40)
            }
        } else {
            column.padding(.bottom, 16)
        }
    }

    private var column: some View {
        VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
            content()
        }
        .frame(maxWidth: scrolls ? SettingsMetrics.pageMaxWidth : .infinity, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, ShellModalMetrics.contentInset)
    }
}

// MARK: - Section + card

enum SettingsCardTone {
    case standard
    /// Destructive actions: the "Danger zone" card.
    case danger
}

/// How a subview of a settings section sits in its card.
enum SettingsCardRole: Hashable, Sendable {
    /// A row of the card (default).
    case row
    /// Explanation of the row above it: shares that row's cell.
    case note
    /// Outside card chrome, between cards (empty states, nested lists).
    case bare
}

extension ContainerValues {
    @Entry var settingsCardRole: SettingsCardRole = .row
}

extension View {
    func settingsCardRole(_ role: SettingsCardRole) -> some View {
        containerValue(\.settingsCardRole, role)
    }
}

/// Pure grouping of a section's subviews into cards and cells.
enum SettingsCardLayout {
    enum Block: Equatable {
        /// One card; each inner array is one cell (a row plus its notes).
        case card([[Int]])
        case bare(Int)
    }

    static func blocks(_ roles: [SettingsCardRole]) -> [Block] {
        var blocks: [Block] = []
        var cells: [[Int]] = []
        for (index, role) in roles.enumerated() {
            switch role {
            case .row:
                cells.append([index])
            case .note:
                if cells.isEmpty {
                    cells.append([index])
                } else {
                    cells[cells.count - 1].append(index)
                }
            case .bare:
                if !cells.isEmpty {
                    blocks.append(.card(cells))
                    cells = []
                }
                blocks.append(.bare(index))
            }
        }
        if !cells.isEmpty { blocks.append(.card(cells)) }
        return blocks
    }
}

/// The rounded card a section's rows sit in: panel fill, soft border, 16 pt
/// row padding, inset hairlines between rows.
struct SettingsCard<Content: View>: View {
    var tone: SettingsCardTone = .standard
    @ViewBuilder let content: () -> Content

    var body: some View {
        Group(subviews: content()) { subviews in
            SettingsCardBlocks(subviews: subviews, tone: tone)
        }
    }
}

/// Lays a section's resolved subviews out as cards and bare views.
private struct SettingsCardBlocks: View {
    let subviews: SubviewsCollection
    let tone: SettingsCardTone

    var body: some View {
        let blocks = SettingsCardLayout.blocks(subviews.map { $0.containerValues.settingsCardRole })
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                switch block {
                case .bare(let index):
                    subviews[index]
                case .card(let cells):
                    card(cells)
                }
            }
        }
    }

    private func card(_ cells: [[Int]]) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(cells.enumerated()), id: \.offset) { offset, cell in
                if offset > 0 {
                    settingsDivider()
                        .padding(.leading, SettingsMetrics.rowInset)
                }
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(cell, id: \.self) { index in
                        subviews[index]
                    }
                }
                .padding(.horizontal, SettingsMetrics.rowInset)
                .padding(.vertical, SettingsMetrics.rowVerticalInset)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(MokunTheme.panelBackground, in: shape)
        .overlay(
            shape.stroke(
                tone == .danger ? MokunTheme.danger.opacity(MokunOpacity.faint) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid),
                lineWidth: 1
            )
        )
        .mokunElevation(.raised)
    }
}

/// One row's share of a `SettingsCard`, for a list too long to build whole: the rows sit in a lazy stack without
/// spacing and each draws the piece of the card behind it.
private struct SettingsCardSlice: ViewModifier {
    let isFirst: Bool
    let isLast: Bool

    /// The card reaches this far past an inner edge, so its corners and rim end fall outside the slice; outside
    /// the card it is the room the shadow gets.
    private static let overhang = MokunRadius.card * 2

    func body(content: Content) -> some View {
        content
            .padding(.horizontal, SettingsMetrics.rowInset)
            .padding(.vertical, SettingsMetrics.rowVerticalInset)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { card }
            .overlay(alignment: .top) {
                if !isFirst { settingsDivider().padding(.leading, SettingsMetrics.rowInset) }
            }
    }

    private var card: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return shape.fill(MokunTheme.panelBackground)
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .mokunElevation(.raised)
            .padding(.top, isFirst ? 0 : -Self.overhang)
            .padding(.bottom, isLast ? 0 : -Self.overhang)
            .mask {
                Rectangle()
                    .padding(.horizontal, -Self.overhang)
                    .padding(.top, isFirst ? -Self.overhang : 0)
                    .padding(.bottom, isLast ? -Self.overhang : 0)
            }
    }
}

extension View {
    /// Draws this row as part of one settings card shared with its neighbours in a lazy stack.
    func settingsCardSlice(isFirst: Bool, isLast: Bool) -> some View {
        modifier(SettingsCardSlice(isFirst: isFirst, isLast: isLast))
    }
}

/// One settings section: a sentence-case header (and optional one-line
/// subtitle) above a `SettingsCard`. The pane's lead section — its title is
/// the pane title — skips the header unless it carries a control; the pane header already says it. A
/// section with no rows renders nothing, header included.
struct SettingsPaneCard<Content: View, Accessory: View>: View {
    let title: String
    var subtitle: String? = nil
    var tone: SettingsCardTone = .standard
    @ViewBuilder let content: () -> Content
    @ViewBuilder let accessory: () -> Accessory

    @Environment(\.settingsPaneTitle) private var paneTitle

    var body: some View {
        Group(subviews: content()) { subviews in
            if !subviews.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    if paneTitle != title || Accessory.self != EmptyView.self {
                        header
                    }
                    SettingsCardBlocks(subviews: subviews, tone: tone)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                // Nested in another section it stands on its own — never a card in a card.
                // On the stack, not the Group: a container value on a Group reaches its rows.
                .settingsCardRole(.bare)
            }
        }
    }

    private var header: some View {
        SettingsSectionHeader(title: title, subtitle: subtitle, tone: tone, accessory: accessory)
    }
}

extension SettingsPaneCard where Accessory == EmptyView {
    init(title: String, subtitle: String? = nil, tone: SettingsCardTone = .standard, @ViewBuilder content: @escaping () -> Content) {
        self.init(title: title, subtitle: subtitle, tone: tone, content: content) { EmptyView() }
    }
}

/// The one section heading of every Settings / Customize page: 15 pt semibold
/// over an optional one-line subtitle, flush with the page title and the card
/// edge so a page has one leading edge. A trailing accessory (Sync, Refresh)
/// sits on the title's line.
struct SettingsSectionHeader<Accessory: View>: View {
    let title: String
    var subtitle: String? = nil
    var tone: SettingsCardTone = .standard
    @ViewBuilder let accessory: () -> Accessory

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .mokunSectionTitle()
                    .foregroundStyle(tone == .danger ? MokunTheme.danger : MokunTheme.ink)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 0)
            accessory()
        }
    }
}

extension SettingsSectionHeader where Accessory == EmptyView {
    init(title: String, subtitle: String? = nil, tone: SettingsCardTone = .standard) {
        self.init(title: title, subtitle: subtitle, tone: tone) { EmptyView() }
    }
}

@MainActor
func settingsSection<Content: View>(
    _ title: String,
    subtitle: String? = nil,
    tone: SettingsCardTone = .standard,
    @ViewBuilder content: @escaping () -> Content
) -> some View {
    SettingsPaneCard(title: title, subtitle: subtitle, tone: tone, content: content)
}

/// A section whose header carries a control on the title's line (a mode switch).
@MainActor
func settingsSection<Content: View, Accessory: View>(
    _ title: String,
    subtitle: String? = nil,
    @ViewBuilder accessory: @escaping () -> Accessory,
    @ViewBuilder content: @escaping () -> Content
) -> some View {
    SettingsPaneCard(title: title, subtitle: subtitle, content: content, accessory: accessory)
}

/// Destructive actions of a pane, in their own red-rimmed card.
@MainActor
func settingsDangerZone<Content: View>(@ViewBuilder content: @escaping () -> Content) -> some View {
    SettingsPaneCard(title: String(localized: "Danger zone"), tone: .danger, content: content)
}

// MARK: - Rows

/// Left half of every settings row: title (+ ⓘ) and an optional secondary
/// description under it.
struct SettingsRowText: View {
    let title: String
    var detail: String? = nil
    var infoTitle: String? = nil
    var infoSections: [(title: String, body: String)] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let infoTitle, !infoSections.isEmpty {
                    SettingsInfoButton(title: infoTitle, sections: infoSections)
                }
            }
            if let detail, !detail.isEmpty {
                Text(detail)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The settings row: title + description left, control right.
struct SettingsRow<Control: View>: View {
    let title: String
    var detail: String? = nil
    var infoTitle: String? = nil
    var infoSections: [(title: String, body: String)] = []
    @ViewBuilder let control: () -> Control

    var body: some View {
        HStack(alignment: .center, spacing: 16) {
            SettingsRowText(title: title, detail: detail, infoTitle: infoTitle, infoSections: infoSections)
            Spacer(minLength: 16)
            control()
        }
        .frame(minHeight: MokunControlSize.row)
    }
}

extension SettingsRow where Control == EmptyView {
    /// A fact row without a control.
    init(title: String, detail: String? = nil) {
        self.init(title: title, detail: detail) { EmptyView() }
    }
}

/// A switch row with an optional plain-language description — "should Mokun
/// do X?". `isEnabled: false` keeps it visible with a lock (GUI rule P4).
struct SettingsToggleRow: View {
    let title: String
    var detail: String? = nil
    @Binding var isOn: Bool
    var isEnabled = true

    var body: some View {
        SettingsRow(title: title, detail: detail) {
            Toggle(title, isOn: $isOn)
                .labelsHidden()
                .toggleStyle(.mokunSwitch)
        }
        .disabled(!isEnabled)
        .opacity(isEnabled ? 1 : 0.55)
    }
}

@MainActor
func settingsSegmentedRow<Value: Hashable>(
    _ label: String,
    detail: String? = nil,
    selection: Binding<Value>,
    options: [SettingsSegmentOption<Value>],
    infoTitle: String? = nil,
    infoSections: [(title: String, body: String)] = []
) -> some View {
    SettingsRow(title: label, detail: detail, infoTitle: infoTitle, infoSections: infoSections) {
        MokunSegmentedControl(
            segments: options.map { .init(value: $0.value, title: .verbatim($0.label), help: .verbatim($0.label)) },
            selection: selection.wrappedValue,
            scale: .settings,
            accessibilityLabel: .verbatim(label)
        ) { selection.wrappedValue = $0 }
    }
}

@MainActor
func settingsMenuRow(
    _ label: String,
    detail: String? = nil,
    selection: Binding<String>,
    options: [(value: String, label: String)],
    icon: @escaping (String) -> String,
    infoTitle: String? = nil,
    infoSections: [(title: String, body: String)] = []
) -> some View {
    SettingsRow(title: label, detail: detail, infoTitle: infoTitle, infoSections: infoSections) {
        SettingsMenuButton(
            label: label,
            selection: selection,
            options: options.map { SettingsSegmentOption(value: $0.value, label: $0.label) },
            icon: icon
        )
    }
}

/// Label left, themed menu picker right.
@MainActor
func settingsPickerRow<Value: Hashable>(
    _ label: String,
    detail: String? = nil,
    selection: Binding<Value>,
    options: [SettingsSegmentOption<Value>]
) -> some View {
    SettingsRow(title: label, detail: detail) {
        SettingsMenuButton(label: label, selection: selection, options: options)
    }
}

@MainActor
func settingsStepperRow(
    _ label: String,
    detail: String? = nil,
    value: Binding<Int>,
    range: ClosedRange<Int>,
    step: Int = 1,
    format: @escaping (Int) -> String = { "\($0)" }
) -> some View {
    SettingsRow(title: label, detail: detail) {
        SettingsStepper(label: label, value: value, range: range, step: step, format: format)
    }
}


/// Secondary explanation. Inside a section it shares the cell of the row
/// above it, so a caveat reads as part of the setting it explains.
@MainActor
func settingsNote(_ text: String) -> some View {
    Text(text)
        .font(MokunType.chrome(MokunType.bodySmall))
        .foregroundStyle(MokunTheme.inkMuted)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .settingsCardRole(.note)
}

@MainActor
func settingsDivider() -> some View {
    MokunDivider(strength: .section)
}

/// Title of the pane showing a section; a section with the same title skips
/// its own header so the page never reads "Appearance › Appearance".
private struct SettingsPaneTitleKey: EnvironmentKey {
    static let defaultValue: String? = nil
}

extension EnvironmentValues {
    var settingsPaneTitle: String? {
        get { self[SettingsPaneTitleKey.self] }
        set { self[SettingsPaneTitleKey.self] = newValue }
    }
}

extension View {
    /// The raised fill and hairline every Settings text field, picker and
    /// editor well shares.
    func settingsFieldBackground<S: InsettableShape>(_ shape: S, fillOpacity: Double = MokunOpacity.nearSolid) -> some View {
        background(
            shape
                .fill(MokunTheme.chromeRaised.opacity(fillOpacity))
                .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
    }
}
