import MokunGUIKit
import SwiftUI

enum SystemMessageKind {
    case info
    case error
}

/// Where a provider failure is fixed, as the runtime names it (`remedy` of a `run_failed` notice or a refused send).
/// A value this client does not know is no remedy, so a newer runtime never shows a dead button.
enum ProviderFailureRemedy: String, Equatable {
    case openProviders = "open_providers"
    case pickModel = "pick_model"

    init?(wire: String?) {
        guard let wire else { return nil }
        self.init(rawValue: wire)
    }

    var buttonTitle: String {
        switch self {
        case .openProviders: String(localized: "Open Providers")
        case .pickModel: String(localized: "Choose another model")
        }
    }

    @MainActor
    func perform(in appState: MokunAppState) {
        switch self {
        case .openProviders: appState.presentSettings(.providers)
        case .pickModel: appState.composerPanels.model += 1
        }
    }
}

extension StoreMessage {
    var isFailureNotice: Bool { noticeKind.map(failureNoticeKinds.contains) ?? false }

    /// The remedy of a failure notice; none for other notices and for notices stored before the field existed.
    var failureRemedy: ProviderFailureRemedy? {
        guard isFailureNotice else { return nil }
        return ProviderFailureRemedy(wire: noticeArgs?["remedy"]?.stringValue)
    }
}

struct SystemNoticePresentation: Equatable {
    let title: String
    let detail: String?
    let icon: String
}

/// `NoticeKind` values (runtime `contracts/notice-types.ts`) that report a failure.
private let failureNoticeKinds: Set<String> = [
    "run_failed", "start_failed", "mcp_prompt_failed", "compaction_failed"
]

/// Tone of a system row: the runtime's `noticeKind` decides, never the text.
func systemMessageKind(for message: StoreMessage) -> SystemMessageKind {
    message.isFailureNotice ? .error : .info
}

/// A failure notice shows the runtime's `title`, `summary` and `icon`; every
/// other row, and one stored without them, shows its text.
func systemNoticePresentation(for message: StoreMessage) -> SystemNoticePresentation {
    if message.isFailureNotice, let title = message.noticeArgs?["title"]?.stringValue {
        return SystemNoticePresentation(
            title: title,
            detail: message.noticeArgs?["summary"]?.stringValue,
            icon: failureIconName(message.noticeArgs?["icon"]?.stringValue)
        )
    }
    return SystemNoticePresentation(
        title: message.text.trimmingCharacters(in: .whitespacesAndNewlines),
        detail: nil,
        icon: message.isFailureNotice ? failureIconName(nil) : "info.circle"
    )
}

/// The live line of a failed run: the newest failure row after the last user
/// message, else the notice as the runtime sent it.
func liveFailurePresentation(messages: [StoreMessage], notice: String?) -> SystemNoticePresentation {
    let turn = messages.suffix(from: messages.lastIndex(where: \.isUser) ?? messages.startIndex)
    if let row = turn.last(where: \.isFailureNotice) { return systemNoticePresentation(for: row) }
    let text = notice?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return SystemNoticePresentation(
        title: text.isEmpty ? String(localized: "Generation failed") : text,
        detail: nil,
        icon: failureIconName(nil)
    )
}

/// SF Symbol of the runtime's `FailureIcon`.
private func failureIconName(_ icon: String?) -> String {
    switch icon {
    case "offline": "wifi.exclamationmark"
    case "unloaded": "bolt.slash"
    default: "exclamationmark.circle"
    }
}

/// Hide failure notices only while live terminal chrome still owns
/// that same status. Pairing with `showsLiveTerminalFailureChrome` — never hide
/// when the live row is gone, or failures become invisible until chat switch.
func shouldHideSystemNoticeAsDuplicateTerminalStatus(
    kind: SystemMessageKind,
    state: AgentState
) -> Bool {
    guard showsLiveTerminalFailureChrome(for: state) else { return false }
    return kind == .error && effectiveGenerationPhase(for: state) == .failed
}

struct PlainSystemRow: View {
    let message: StoreMessage
    let isFirst: Bool
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatSessionFacts) private var session
    @State private var isContinuing = false

    init(message: StoreMessage, isFirst: Bool = false) {
        self.message = message
        self.isFirst = isFirst
    }

    private var kind: SystemMessageKind { systemMessageKind(for: message) }
    private var presentation: SystemNoticePresentation { systemNoticePresentation(for: message) }
    private var showsContinue: Bool { session.canContinue && !isAnsweredLater }
    /// A failure answered by a later run keeps its text but loses its buttons.
    private var isAnsweredLater: Bool { session.answeredAfter(order: message.order) }
    private var remedy: ProviderFailureRemedy? { kind == .error && !isAnsweredLater ? message.failureRemedy : nil }
    private var hidesAsDuplicateTerminalStatus: Bool { session.hiddenNoticeKinds.contains(kind) }

    private var tint: Color {
        switch kind {
        case .error: return MokunTheme.danger
        case .info: return MokunTheme.inkMuted
        }
    }

    @ViewBuilder
    var body: some View {
        let presentation = self.presentation
        if hidesAsDuplicateTerminalStatus {
            EmptyView()
        } else if let checkpoint = message.compaction {
            CompactionDividerRow(title: message.text, checkpoint: checkpoint)
        } else if let started = AgentStartedNotice.make(message) {
            AgentStartedNoticeRow(notice: started, isFirst: isFirst)
        } else if kind == .info {
            VStack(spacing: 8) {
                Text(presentation.title)
                    .font(isFirst
                          ? MokunType.chrome(MokunType.sectionTitle, weight: .medium)
                          : MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
                if message.offers(.undoRewind, generating: session.generating) { UndoRestoreButton() }
            }
                .frame(maxWidth: .infinity, alignment: .center)
                .padding(.horizontal, 20)
                .padding(.vertical, isFirst ? 14 : 6)
                .padding(.top, isFirst ? 48 : 0)
        } else {
            VStack(spacing: 8) {
                ZStack {
                    Circle()
                        .fill(tint.opacity(MokunOpacity.tint))
                    MokunSymbolImage(
                        name: presentation.icon,
                        pointSize: MokunIconSize.inline,
                        weight: .semibold
                    )
                        .foregroundStyle(tint.opacity(MokunOpacity.nearSolid))
                }
                .frame(width: 28, height: 28)

                VStack(spacing: 4) {
                    Text(presentation.title)
                        .font(MokunType.chatChrome(fontSize, offset: -2, min: MokunType.caption, max: MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                    if let detail = presentation.detail, !detail.isEmpty {
                        Text(detail)
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .multilineTextAlignment(.center)
                    }
                }

                if remedy != nil || showsContinue {
                    HStack(spacing: 8) {
                        if let remedy { FailureRemedyButton(remedy: remedy) }
                        if showsContinue { ContinueGenerationButton(isContinuing: $isContinuing) }
                    }
                }
            }
            .frame(maxWidth: 520)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(MokunTheme.panelBackground.opacity(MokunOpacity.strong))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                            .stroke(tint.opacity(MokunOpacity.tint), lineWidth: 1)
                    )
            )
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.horizontal, 20)
            .padding(.vertical, 4)
        }
    }
}

/// The fix a failure notice offers, drawn as the primary action beside "Continue".
struct FailureRemedyButton: View {
    let remedy: ProviderFailureRemedy
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Button { remedy.perform(in: appState) } label: {
            Text(remedy.buttonTitle)
                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.onAccent)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(MokunAccentFill(shape: Capsule()))
        }
        .buttonStyle(.mokunPressable)
    }
}

struct ContinueGenerationButton: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatFontSize) private var fontSize
    @Binding var isContinuing: Bool

    init(isContinuing: Binding<Bool> = .constant(false)) {
        self._isContinuing = isContinuing
    }

    var body: some View {
        Button {
            isContinuing = true
            Task {
                let failure = await apiService.performUserAction(
                    method: "resume",
                    fallback: String(localized: "Generation could not be continued.")
                )
                isContinuing = false
                if let failure { appState.showToast(failure, isError: true) }
            }
        } label: {
            HStack(spacing: 6) {
                if isContinuing {
                    MokunSpinner(size: .mini)
                } else {
                    Image(systemName: "play.fill")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                        .accessibilityHidden(true)
                }
                Text(isContinuing ? String(localized: "Continuing…") : String(localized: "Continue"))
                    .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .semibold))
            }
            .foregroundStyle(MokunTheme.accent)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(
                Capsule()
                    .fill(MokunTheme.accent.opacity(MokunOpacity.hoverFill))
                    .overlay(Capsule().stroke(MokunTheme.accentFill.opacity(MokunOpacity.tintStrong), lineWidth: 1))
            )
        }
        .buttonStyle(.plain)
        .disabled(isContinuing)
    }
}
