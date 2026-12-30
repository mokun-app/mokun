import MokunGUIKit
import SwiftUI

/// One line per check: a pass / fail glyph, the label (monospaced when it is code), a failed check's reason and place below.
struct StepChecksList: View {
    let checks: [StepDetailCheck]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(checks.enumerated()), id: \.offset) { _, check in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: check.passed ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .font(MokunType.chatCaption(fontSize))
                        .foregroundStyle(check.passed ? MokunTheme.success : MokunTheme.danger)
                        .accessibilityLabel(check.passed ? String(localized: "Passed") : String(localized: "Failed"))
                    VStack(alignment: .leading, spacing: 1) {
                        label(check)
                        if let note = check.note, !note.isEmpty {
                            Text(note)
                                .font(MokunType.chatCaption(fontSize))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(2)
                        }
                        if let place = check.place, !place.isEmpty { CheckPlace(place: place, url: check.url) }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    @ViewBuilder
    private func label(_ check: StepDetailCheck) -> some View {
        let text = Text(check.label).foregroundStyle(MokunTheme.inkSecondary)
        if check.code == true {
            text
                .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                .lineLimit(1)
                .truncationMode(.middle)
                .help(check.label)
        } else {
            text
                .font(MokunType.chatCaption(fontSize))
                .lineLimit(2)
                .truncationMode(.tail)
                .help(check.label)
        }
    }
}

/// Where a failed test failed; a link into the editor when the runtime found the file.
private struct CheckPlace: View {
    let place: String
    let url: String?
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        if let target = url.flatMap(URL.init(string:)) {
            Button { ChatLinkOpenPolicy.open(target) } label: { text.foregroundStyle(MokunTheme.accent) }
                .buttonStyle(.plain)
                .help(String(localized: "Open in Editor"))
        } else {
            text.foregroundStyle(MokunTheme.inkMuted)
        }
    }

    private var text: some View {
        Text(place)
            .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
            .lineLimit(1)
            .truncationMode(.middle)
    }
}
