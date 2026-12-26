import MokunGUIKit
import SwiftUI

enum SystemMessageKind {
    case info
    case error
    case paused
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
        case .pickModel: appState.modelPickerRequest += 1
        }
    }
}

extension StoreMessage {
    /// The remedy of a failure notice; none for other notices and for notices stored before the field existed.
    var failureRemedy: ProviderFailureRemedy? {
        guard let noticeKind, failureNoticeKinds.contains(noticeKind) else { return nil }
        return ProviderFailureRemedy(wire: noticeArgs?["remedy"]?.stringValue)
    }
}

struct SystemNoticePresentation {
    let title: String
    let detail: String?
    let icon: String
}

/// `NoticeKind` values (runtime `contracts/notice-types.ts`) that report a failure.
private let failureNoticeKinds: Set<String> = [
    "run_failed", "start_failed", "mcp_prompt_failed", "compaction_failed"
]

/// Tone of a system row. The runtime's `noticeKind` decides; the English text
/// is read only for transcripts written before notices carried a kind.
func systemMessageKind(for message: StoreMessage) -> SystemMessageKind {
    guard let noticeKind = message.noticeKind else { return systemMessageKind(for: message.text) }
    return failureNoticeKinds.contains(noticeKind) ? .error : .info
}

/// Legacy: classifies a kind-less stored notice by its text.
func systemMessageKind(for text: String) -> SystemMessageKind {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = trimmed.lowercased()
    if lower.hasPrefix("error:") || lower.contains("connection lost") || lower.contains("stream") && lower.contains("fail") {
        return .error
    }
    if lower.contains("maximum turn") || lower.contains("turn limit") || lower.contains("ask me to continue") {
        return .paused
    }
    if lower.contains("stopped by user") || lower.hasPrefix("generation stopped") {
        return .paused
    }
    return .info
}

func systemNoticePresentation(for text: String, kind: SystemMessageKind) -> SystemNoticePresentation {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let withoutErrorPrefix = trimmed.replacingOccurrences(
        of: #"^Error:\s*"#,
        with: "",
        options: [.regularExpression, .caseInsensitive]
    )
    let lower = withoutErrorPrefix.lowercased()

    switch kind {
    case .error:
        if lower.contains("model is unloaded") || lower.contains("model unloaded") {
            return modelUnloadedPresentation()
        }
        return humanizeProviderSystemNotice(withoutErrorPrefix)
    case .paused:
        return SystemNoticePresentation(
            title: lower.contains("stopped") ? String(localized: "Stopped") : String(localized: "Paused"),
            detail: conciseSystemDetail(withoutErrorPrefix),
            icon: lower.contains("stopped") ? "stop.circle" : "pause.circle"
        )
    case .info:
        return SystemNoticePresentation(title: withoutErrorPrefix, detail: nil, icon: "info.circle")
    }
}

func systemNoticePresentation(for message: StoreMessage, kind: SystemMessageKind) -> SystemNoticePresentation {
    guard message.noticeKind != nil, kind == .error else {
        return systemNoticePresentation(for: message.text, kind: kind)
    }
    return failureNoticePresentation(
        text: message.text,
        errorKind: message.noticeArgs?["errorKind"]?.stringValue,
        keepsDetail: message.failureRemedy != nil
    )
}

/// A failure notice with a `noticeKind`, or the live notice of a failed run
/// (`generationNotice` + `generationFailureKind`): the runtime already wrote it
/// as `Title: detail` in the UI language (`formatProviderError`), so the title
/// is taken as is and the provider `errorKind` only picks the icon — no cause
/// is re-derived from the text. A notice that does not split falls back to the
/// class copy of a kind the app has words for.
func failureNoticePresentation(text: String, errorKind: String?, keepsDetail: Bool = false) -> SystemNoticePresentation {
    let body = text
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: #"^\[(.*)\]$"#, with: "$1", options: .regularExpression)
        .replacingOccurrences(of: #"^Error:\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
    let icon = providerFailureIcon(errorKind: errorKind)
    if let split = splitHumanProviderNotice(body) {
        return SystemNoticePresentation(
            title: split.title,
            detail: conciseSystemDetail(split.detail, limit: keepsDetail ? nil : 150) ?? split.detail,
            icon: icon
        )
    }
    if let classCopy = failureClassPresentation(errorKind: errorKind) { return classCopy }
    return SystemNoticePresentation(title: String(localized: "Generation failed"), detail: conciseSystemDetail(body), icon: icon)
}

/// Class copy per runtime `ProviderFailureKind`; the same words the legacy text matcher shows.
private func failureClassPresentation(errorKind: String?) -> SystemNoticePresentation? {
    switch errorKind {
    case "model_unloaded": return modelUnloadedPresentation()
    case "quota_exhausted": return outOfCreditsPresentation()
    case "rate_limited": return rateLimitedPresentation()
    default: return nil
    }
}

private func modelUnloadedPresentation() -> SystemNoticePresentation {
    SystemNoticePresentation(
        title: String(localized: "Model unloaded"),
        detail: String(localized: "Load the selected model in the provider, then continue."),
        icon: providerFailureIcon(errorKind: "model_unloaded")
    )
}

private func outOfCreditsPresentation() -> SystemNoticePresentation {
    SystemNoticePresentation(
        title: String(localized: "Out of credits"),
        detail: String(localized: "The selected provider has no remaining token balance. Top up the account, then continue."),
        icon: providerFailureIcon(errorKind: "quota_exhausted")
    )
}

private func rateLimitedPresentation() -> SystemNoticePresentation {
    SystemNoticePresentation(
        title: String(localized: "Rate limited"),
        detail: String(localized: "The provider is temporarily limiting requests. Wait a moment, then continue."),
        icon: providerFailureIcon(errorKind: "rate_limited")
    )
}

/// Icon for a runtime `ProviderFailureKind` (`provider-errors.ts`).
func providerFailureIcon(errorKind: String?) -> String {
    switch errorKind {
    case "model_unloaded": return "bolt.slash"
    case "provider_unreachable", "stream_stalled", "malformed_sse": return "wifi.exclamationmark"
    default: return "exclamationmark.circle"
    }
}

/// Legacy (kind-less stored notices): the runtime already sends `Title: detail`. Old stored notices still dump JSON —
/// those fold into the same class copy so old sessions do not show raw bodies.
func humanizeProviderSystemNotice(_ text: String) -> SystemNoticePresentation {
    let lower = text.lowercased()
    if looksLikeQuotaProviderNotice(text) { return outOfCreditsPresentation() }
    if looksLikeRateLimitProviderNotice(text) { return rateLimitedPresentation() }
    if let split = splitHumanProviderNotice(text) {
        return SystemNoticePresentation(
            title: split.title,
            detail: conciseSystemDetail(split.detail) ?? split.detail,
            icon: providerNoticeIcon(for: split.title)
        )
    }
    if lower.contains("connection lost") || lower.contains("stream") {
        return SystemNoticePresentation(
            title: String(localized: "Connection interrupted"),
            detail: conciseSystemDetail(text),
            icon: "wifi.exclamationmark"
        )
    }
    if lower.contains("provider rejected") || lower.contains("provider request failed") || lower.contains("http ") {
        return SystemNoticePresentation(
            title: String(localized: "Provider rejected request"),
            detail: conciseSystemDetail(text),
            icon: "exclamationmark.circle"
        )
    }
    return SystemNoticePresentation(
        title: String(localized: "Generation failed"),
        detail: conciseSystemDetail(text),
        icon: "exclamationmark.circle"
    )
}

func looksLikeQuotaProviderNotice(_ text: String) -> Bool {
    let lower = text.lowercased()
    if lower.contains("out of credits") { return true }
    if lower.contains("insufficient_quota") || lower.contains("insufficient_credit") { return true }
    if lower.range(of: #"http\s*402\b"#, options: .regularExpression) != nil { return true }
    if lower.range(of: #"failed with\s*402\b"#, options: .regularExpression) != nil { return true }
    return lower.range(of: #"insufficient.{0,40}(quota|balance|credit)"#, options: .regularExpression) != nil
}

func looksLikeRateLimitProviderNotice(_ text: String) -> Bool {
    let lower = text.lowercased()
    if lower.hasPrefix("rate limited") { return true }
    if lower.contains("rate_limit") { return true }
    if lower.range(of: #"http\s*429\b"#, options: .regularExpression) != nil { return true }
    if lower.range(of: #"failed with\s*429\b"#, options: .regularExpression) != nil { return true }
    return lower.contains("too many requests")
}

/// Shared `Title: detail` split (MokunGUIKit — same rule on the Companion).
func splitHumanProviderNotice(_ text: String) -> (title: String, detail: String)? {
    GenerationNoticePresentation.splitTitle(text)
}

func providerNoticeIcon(for title: String) -> String {
    let lower = title.lowercased()
    if lower.contains("connection") || lower.contains("stream") || lower.contains("unreachable") {
        return "wifi.exclamationmark"
    }
    return "exclamationmark.circle"
}

func containsRawJson(_ text: String) -> Bool {
    text.contains("{") && (text.contains("\"") || text.contains("'"))
}

func extractQuotedJsonField(_ text: String, key: String) -> String? {
    let pattern = "\"\(NSRegularExpression.escapedPattern(for: key))\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\""
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let ns = text as NSString
    guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
          match.numberOfRanges > 1 else { return nil }
    let captured = ns.substring(with: match.range(at: 1))
        .replacingOccurrences(of: "\\\"", with: "\"")
        .trimmingCharacters(in: .whitespacesAndNewlines)
    return captured.isEmpty ? nil : captured
}

/// `limit` shortens provider text of unknown length; a notice whose copy the runtime wrote (it names a remedy) keeps it whole.
func conciseSystemDetail(_ text: String, limit: Int? = 150) -> String? {
    var value = text
        .replacingOccurrences(of: #"Request:\s*.*$"#, with: "", options: .regularExpression)
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: CharacterSet(charactersIn: " ;."))
    if containsRawJson(value) {
        if let extracted = extractQuotedJsonField(value, key: "message") {
            value = extracted
        } else if let brace = value.firstIndex(of: "{") {
            value = String(value[..<brace]).trimmingCharacters(in: CharacterSet(charactersIn: " ;:"))
        }
    }
    value = value
        .replacingOccurrences(of: #"^Provider request failed with\s*\d{3}\s*:?\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
        .replacingOccurrences(of: #"^HTTP\s+\d{3}\s*:?\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: CharacterSet(charactersIn: " ;."))
    if containsRawJson(value) || value.hasPrefix("{") {
        return nil
    }
    if let limit, value.count > limit {
        value = String(value.prefix(limit - 3)).trimmingCharacters(in: .whitespacesAndNewlines) + "..."
    }
    return value.isEmpty ? nil : value
}

/// Hide Error:/Stopped system notices only while live terminal chrome still owns
/// that same status. Pairing with `showsLiveTerminalFailureChrome` — never hide
/// when the live row is gone, or failures become invisible until chat switch.
func shouldHideSystemNoticeAsDuplicateTerminalStatus(
    kind: SystemMessageKind,
    state: AgentState
) -> Bool {
    guard showsLiveTerminalFailureChrome(for: state) else { return false }
    let phase = effectiveGenerationPhase(for: state)
    switch (kind, phase) {
    case (.error, .failed), (.paused, .stopped):
        return true
    default:
        return false
    }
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
    private var presentation: SystemNoticePresentation {
        systemNoticePresentation(for: message, kind: kind)
    }
    private var showsContinue: Bool { session.canContinue && !isAnsweredLater }
    /// A failure answered by a later run keeps its text but loses its buttons.
    private var isAnsweredLater: Bool { session.answeredAfter(order: message.order) }
    private var remedy: ProviderFailureRemedy? { kind == .error && !isAnsweredLater ? message.failureRemedy : nil }
    private var hidesAsDuplicateTerminalStatus: Bool { session.hiddenNoticeKinds.contains(kind) }

    private var tint: Color {
        switch kind {
        case .error: return MokunTheme.danger
        case .paused: return MokunTheme.warning
        case .info: return MokunTheme.inkMuted
        }
    }

    @ViewBuilder
    var body: some View {
        // Derived once per body: every access to the computed property runs its regex passes.
        let presentation = self.presentation
        if hidesAsDuplicateTerminalStatus || isHiddenSystemNotice(message) {
            EmptyView()
        } else if let checkpoint = message.compaction {
            CompactionDividerRow(title: message.text, checkpoint: checkpoint)
        } else if let started = AgentStartedNotice.make(message) {
            AgentStartedNoticeRow(notice: started, isFirst: isFirst)
        } else if kind == .info {
            Text(presentation.title)
                .font(isFirst
                      ? MokunType.chrome(MokunType.sectionTitle, weight: .medium)
                      : MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .multilineTextAlignment(.center)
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
