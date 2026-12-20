import SwiftUI

/// The one statement that the computer is out of reach, floating under the navigation bar: the chat
/// below stays readable and the composer queues text, so nothing else repeats it. A capsule while the
/// phone connects or reads its offline copy; a card with Retry once the connection has failed.
struct ConnectionCapsule: View {
    enum Phase: Equatable {
        case connecting
        /// Reading the phone's copy of a chat; the host reconnects on its own.
        case offline
        case unreachable
    }

    let phase: Phase
    let lastSyncedAt: Date?
    var retry: (() -> Void)?

    @ScaledMetric(relativeTo: .body) private var badgeSide: CGFloat = 38
    /// Apple's smallest touch target. @provenance external
    @ScaledMetric(relativeTo: .body) private var buttonSide: CGFloat = 44
    /// The breathing dot of the connecting capsule. @provenance design
    private static let dotDiameter: CGFloat = 9

    private var kind: HostKind { HostKind.current }

    var body: some View {
        Group {
            switch phase {
            case .connecting, .offline: capsule
            case .unreachable: card
            }
        }
        .padding(.horizontal, CompanionSpace.s14)
        .padding(.top, CompanionSpace.s8)
        .frame(maxWidth: .infinity)
        .transition(.move(edge: .top).combined(with: .opacity))
    }

    private var capsule: some View {
        HStack(spacing: CompanionSpace.s10) {
            if phase == .connecting {
                CompanionWorkingDot(
                    tint: CompanionTheme.accent, diameter: Self.dotDiameter,
                    cycle: CompanionWorkingDot.railBreathCycle, label: String(localized: "Connecting to your \(kind.name)")
                )
                Text("Connecting to your \(kind.name)")
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
            } else {
                Image(systemName: "wifi.slash")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .accessibilityHidden(true)
                Text(Self.text(syncedAt: lastSyncedAt))
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkSecondary)
            }
        }
        .lineLimit(1)
        .padding(.horizontal, CompanionSpace.s16)
        .padding(.vertical, CompanionSpace.s10)
        .background(surface(Capsule(style: .continuous)))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }

    private var card: some View {
        HStack(spacing: CompanionSpace.s12) {
            Image(systemName: "wifi.slash")
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                .foregroundStyle(CompanionTheme.danger)
                .frame(width: badgeSide, height: badgeSide)
                .background(Circle().fill(CompanionTheme.danger.opacity(CompanionOpacity.tint)))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text("\(kind.name) unreachable")
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text(Self.hint(syncedAt: lastSyncedAt))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if let retry {
                // A glyph, not a word: "Retry" runs to two lines in several languages beside the hint.
                Button {
                    Haptics.tap()
                    retry()
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                        .foregroundStyle(CompanionTheme.windowBackground)
                        .frame(width: buttonSide, height: buttonSide)
                        .background(Circle().fill(CompanionTheme.ink))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("Retry"))
            }
        }
        .padding(.vertical, CompanionSpace.s12)
        .padding(.leading, CompanionSpace.s14)
        .padding(.trailing, CompanionSpace.s12)
        .background(surface(RoundedRectangle(cornerRadius: CompanionRadius.composer, style: .continuous)))
    }

    /// A raised panel over the transcript: panel fill, soft border, floating shadow.
    private func surface<S: InsettableShape>(_ shape: S) -> some View {
        shape.fill(CompanionTheme.panelBackground)
            .overlay(shape.strokeBorder(CompanionTheme.borderSoft, lineWidth: 1))
            .companionElevation(.float)
    }

    /// "Offline · last synced 14:02"; today shows the clock time, an earlier day the date with it.
    nonisolated static func text(syncedAt: Date?, now: Date = Date(), calendar: Calendar = .current) -> String {
        guard let syncedAt else { return String(localized: "Offline") }
        return String(localized: "Offline · last synced \(syncTime(syncedAt, now: now, calendar: calendar))")
    }

    /// What to check on the computer, then when the phone last heard from it.
    nonisolated static func hint(syncedAt: Date?, now: Date = Date(), calendar: Calendar = .current) -> String {
        let check = String(localized: "Is it asleep, or is Mokun closed there?")
        guard let syncedAt else { return check }
        return check + " " + String(localized: "Last synced \(syncTime(syncedAt, now: now, calendar: calendar)).")
    }

    /// Never a time the phone cannot place: an earlier day carries its date.
    nonisolated private static func syncTime(_ date: Date, now: Date, calendar: Calendar) -> String {
        let style: Date.FormatStyle = calendar.isDate(date, inSameDayAs: now)
            ? .dateTime.hour().minute()
            : .dateTime.month(.abbreviated).day().hour().minute()
        return date.formatted(style)
    }
}
