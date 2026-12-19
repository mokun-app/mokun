import SwiftUI

/// The one statement that the Mac is out of reach: "Offline · last synced 14:02". The chat below stays
/// readable and the composer queues text; nothing else repeats it.
struct OfflineLine: View {
    let lastSyncedAt: Date?
    let retrying: Bool

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            if retrying {
                ProgressView().controlSize(.mini)
            } else {
                Image(systemName: "wifi.slash")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .accessibilityHidden(true)
            }
            Text(Self.text(syncedAt: lastSyncedAt))
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .lineLimit(1)
            Spacer(minLength: CompanionSpace.s0)
        }
        .foregroundStyle(CompanionTheme.inkSecondary)
        .padding(.horizontal, CompanionSpace.s14)
        .padding(.vertical, CompanionSpace.s8)
        .background(CompanionTheme.panelMuted)
        .accessibilityElement(children: .combine)
    }

    /// Today shows the clock time, an earlier day the date with it; never a time the phone cannot place.
    nonisolated static func text(syncedAt: Date?, now: Date = Date(), calendar: Calendar = .current) -> String {
        guard let syncedAt else { return String(localized: "Offline") }
        let style: Date.FormatStyle = calendar.isDate(syncedAt, inSameDayAs: now)
            ? .dateTime.hour().minute()
            : .dateTime.month(.abbreviated).day().hour().minute()
        return String(localized: "Offline · last synced \(syncedAt.formatted(style))")
    }
}
