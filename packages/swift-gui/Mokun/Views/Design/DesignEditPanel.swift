import SwiftUI

/// The picked element's fields in the page panel's Change tab: its name (and text), then the sections
/// `DesignElementKind.sections` names — Text, Color, Spacing, Corners and "More options", closed until opened
/// and from then on open. Changes
/// preview live and are written as the user goes (`DesignEditStore`); its text is typed in the page itself.
/// Mirrors Tauri `DesignEditView.tsx`.
struct DesignEditPanel: View {
    let store: DesignEditStore
    /// The surface's selection: whether the element can be changed by hand, and the sentence for when not.
    let selection: any DesignSelectBarModel

    @AppStorage(MokunDefaultsKey.designInspectorShowsMoreOptions) private var showsMore = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let target = store.target {
                header(target)
                let kind = DesignElementKind(target)
                let unreachable = selection.select.isPickedUnreachable
                if unreachable { askInstead } else { DesignAlikeScopeView(store: store) }
                MokunPanelStack {
                    ForEach(kind.sections) { group in section(group, kind: kind, unreachable: unreachable) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var askInstead: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(DesignElementReachText.line)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            DesignSelectionBarSentence(store: selection, pick: selection.select.pick, onSent: { selection.select.close() })
        }
    }

    private func header(_ target: DesignEditTarget) -> some View {
        let label = DesignElementName.title(target.anchor.label)
        return VStack(alignment: .leading, spacing: 2) {
            Text(label.isEmpty ? String(localized: "Selection") : label)
                .mokunTier(.title)
                .lineLimit(1)
                .truncationMode(.tail)
                .accessibilityAddTraits(.isHeader)
            if let excerpt = DesignEditChanges.excerpt(of: target) {
                Text(String(localized: "“\(excerpt)”"))
                    .mokunTier(.detail)
                    .lineLimit(2)
            }
        }
    }

    @ViewBuilder
    private func section(_ group: DesignEditGroup, kind: DesignElementKind, unreachable: Bool) -> some View {
        let fields = VStack(alignment: .leading, spacing: 14) {
            ForEach(group.fields, id: \.self) { control(for: $0, kind: kind) }
        }
        .disabled(unreachable)
        switch group.section {
        case .more:
            MokunPanelSection {
                MokunSectionHeader(
                    title: String(localized: "More options"),
                    isOpen: showsMore,
                    onToggle: { withAnimation(MokunMotion.standard) { showsMore.toggle() } }
                )
                if showsMore { fields }
            }
        case .image: titled(String(localized: "Image"), fields)
        case .text: titled(String(localized: "Text"), fields)
        case .color: titled(String(localized: "Color"), fields)
        case .spacing: titled(String(localized: "Spacing"), fields)
        case .corners: titled(String(localized: "Corners"), fields)
        }
    }

    private func titled(_ title: String, _ fields: some View) -> some View {
        MokunPanelSection {
            MokunSectionHeader(title: title)
            fields
        }
    }

    @ViewBuilder
    private func control(for control: DesignEditControl, kind: DesignElementKind) -> some View {
        switch control {
        case .weight:
            HStack(spacing: 8) {
                Text("Bold")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer(minLength: 0)
                DesignBoldToggle(store: store)
            }
        case .size:
            HStack(spacing: 8) {
                Text("Size")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer(minLength: 0)
                DesignSizeStepper(store: store)
            }
        case .alignment:
            MokunSegmentedControl(
                segments: DesignTextAlignment.allCases.map {
                    .init(value: $0.rawValue, systemImage: $0.symbol, help: $0.title)
                },
                selection: DesignTextAlignment.current(store.styleValue("text-align")).rawValue,
                accessibilityLabel: "Alignment"
            ) { store.setStyle("text-align", $0) }
        case .imageReplace:
            DesignImageReplaceButton(store: store)
        case .imageFit:
            HStack(spacing: 8) {
                Text("Picture fit")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer(minLength: 0)
                DesignImageFitMenu(store: store)
            }
        case .altText:
            HStack(spacing: 8) {
                Text("Alt text")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer(minLength: 0)
                DesignAltTextButton(store: store)
            }
        case .color, .background:
            DesignEditColorSection(store: store, kind: kind, showsTitle: false)
        case .padding, .margin, .radius, .gap, .layout:
            DesignEditSpacingControls(store: store, controls: [control])
        }
    }
}
