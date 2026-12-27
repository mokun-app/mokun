import MokunGUIKit
import SwiftUI

/// A stretch of browser calls as one card in the rail: a header with the run's state, the page in a small
/// browser window (live while the pane streams it), the last steps, and "Open in browser". The window opens the
/// page in the pane; the step toggle, the flow save and the button are controls of their own. Steps in the user's
/// own browser name it in the header and lead nowhere in the pane.
struct BrowserStepCardView: View {
    let card: BrowserStepCard
    var startsExpanded = false
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        BrowserStepCardBody(card: card, client: apiService, startsExpanded: startsExpanded)
    }
}

struct BrowserStepCardBody: View {
    let card: BrowserStepCard
    @State private var save: BrowserFlowSaveModel
    private let client: BrowserFlowSaveClient?
    @State private var expanded: Bool
    @State private var isHovered = false
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService

    static let maxWidth: CGFloat = 480

    init(card: BrowserStepCard, client: BrowserFlowSaveClient?, startsExpanded: Bool = false) {
        self.card = card
        self.client = client
        _expanded = State(initialValue: startsExpanded)
        _save = State(initialValue: BrowserFlowSaveModel(stepIds: card.stepIds, client: client))
    }

    /// The card grows while its run goes on: the save follows the steps, unless one is being named or written.
    static func saveModel(
        _ held: BrowserFlowSaveModel, stepIds: [String], client: BrowserFlowSaveClient?
    ) -> BrowserFlowSaveModel {
        switch held.phase {
        case .naming, .saving: held
        default: BrowserFlowSaveModel(stepIds: stepIds, client: client)
        }
    }

    /// The name prompt opens on the steps the card shows now, also when it grew under an earlier prompt.
    static func namingModel(
        _ held: BrowserFlowSaveModel, stepIds: [String], client: BrowserFlowSaveClient?
    ) -> BrowserFlowSaveModel {
        let model = saveModel(held, stepIds: stepIds, client: client)
        model.beginNaming()
        return model
    }

    private var tabs: [BrowserPaneTab] { apiService.workspace.browserPane?.tabs ?? [] }
    private var address: String? { BrowserCardPresentation.address(card, title: "") }
    private var pageTitle: String? { BrowserCardPresentation.heading(card, tabs: tabs) }
    private var canShow: Bool { card.show != nil && BrowserPaneChatRouter.show != nil }
    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            BrowserCardHeader(card: card)
            if card.showsWindow { window.padding(.bottom, 14) }
            VStack(alignment: .leading, spacing: 14) {
                if let pageTitle {
                    Text(verbatim: pageTitle)
                        .font(MokunType.chatUi(fontSize + 1, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                BrowserStepList(card: card, expanded: $expanded)
                if canShow || BrowserFlowSaveModel.canOffer(card) { actions }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 16)
            if save.phase != .idle, !save.isNaming {
                MokunDivider()
                BrowserFlowOutcomeLine(model: save)
                    .padding(12)
            }
        }
        .frame(maxWidth: Self.maxWidth, alignment: .leading)
        .background(MokunTheme.panelBackground, in: shape)
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(isHovered && canShow ? MokunOpacity.strong : MokunOpacity.nearSolid), lineWidth: 1))
        .mokunElevation(.raised)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .browserFlowNameSheet(save)
        .onChange(of: card.stepIds) { _, stepIds in save = Self.saveModel(save, stepIds: stepIds, client: client) }
        .accessibilityElement(children: .contain)
    }

    /// The page in a small window: the whole window opens the page in the pane.
    @ViewBuilder
    private var window: some View {
        if canShow {
            Button { BrowserPaneChatRouter.show?(card.show) } label: { BrowserCardWindow(card: card, address: address) }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .accessibilityLabel(Text(verbatim: accessibilityLabel))
                .accessibilityHint(Text("Open in browser"))
                .padding(.horizontal, 16)
        } else {
            BrowserCardWindow(card: card, address: address)
                .padding(.horizontal, 16)
        }
    }

    private var actions: some View {
        HStack(spacing: 8) {
            if canShow {
                Button("Open in browser") { BrowserPaneChatRouter.show?(card.show) }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            }
            if BrowserFlowSaveModel.canOffer(card) {
                Button("Save as flow") { save = Self.namingModel(save, stepIds: card.stepIds, client: client) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            Spacer(minLength: 0)
        }
    }

    private var accessibilityLabel: String {
        [BrowserCardPresentation.title(card, tabs: tabs), address, BrowserCardStatus.plainText(card)].compactMap { $0 }.joined(separator: ", ")
    }
}
