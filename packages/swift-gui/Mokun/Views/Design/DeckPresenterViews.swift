import MokunGUIKit
import SwiftUI

/// A design page in a native web view laid out in whatever space it is given
/// (the audience's full screen, a presenter thumbnail).
struct DeckPageSlot: View {
    let host: DesignPreviewHost
    let endpoint: @MainActor () -> DesignPreviewEndpoint?

    var body: some View {
        let frame = host.display.frameSize
        Color.clear
            .overlay(alignment: .top) {
                DesignPreviewWebView(host: host, endpoint: endpoint)
                    .frame(width: max(frame.width, 1), height: max(frame.height, 1))
            }
            .clipped()
            .onGeometryChange(for: CGSize.self) { $0.size } action: { host.slotSize = $0 }
            .designPreviewDialogs(host)
    }
}

/// What the audience sees: the slide. On a single screen the presenter view
/// lies over it as an overlay (P toggles it).
struct DeckAudienceView: View {
    let session: DeckPresenterSession

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            DeckPageSlot(host: session.audience, endpoint: session.endpoint)
                .background(Color.black)
            if session.showsOverlay {
                DeckPresenterPanel(session: session, showsCurrent: false)
                    .frame(width: 440)
                    .background(MokunTheme.panelBackground, in: RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
                    .shadow(color: MokunTheme.shadowInk.opacity(0.3), radius: 18, y: 6)
                    .padding(20)
            }
        }
        .ignoresSafeArea()
    }
}

/// The presenter's window content (second screen).
struct DeckPresenterView: View {
    let session: DeckPresenterSession

    var body: some View {
        DeckPresenterPanel(session: session, showsCurrent: true)
            .background(MokunTheme.windowBackground)
    }
}

/// The slide now (optional), the next slide, the speaker notes, the position
/// and the timer. Reading state only: every key and button is a
/// `DeckPresenterAction` on the session.
struct DeckPresenterPanel: View {
    let session: DeckPresenterSession
    let showsCurrent: Bool

    var body: some View {
        if showsCurrent {
            HStack(alignment: .top, spacing: 20) {
                VStack(alignment: .leading, spacing: 14) {
                    thumbnail(String(localized: "Now"), host: session.current, isLast: false)
                    thumbnail(String(localized: "Next slide"), host: session.upcoming, isLast: !session.hasNext)
                }
                .frame(minWidth: 280, idealWidth: 420, maxWidth: 520)
                details
            }
            .padding(20)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                thumbnail(String(localized: "Next slide"), host: session.upcoming, isLast: !session.hasNext)
                    .frame(maxWidth: 240)
                details.frame(maxHeight: 260)
            }
            .padding(16)
        }
    }

    private func thumbnail(_ title: String, host: DesignPreviewHost, isLast: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
            let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
            ZStack {
                DeckPageSlot(host: host, endpoint: session.endpoint)
                    .background(Color.black)
                    .allowsHitTesting(false)
                if isLast {
                    MokunTheme.panelMuted
                    Text("Last slide")
                        .font(MokunType.chrome(MokunType.label, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .aspectRatio(16.0 / 9.0, contentMode: .fit)
            .clipShape(shape)
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(title)
        }
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(session.positionLabel)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityLabel(String(localized: "Slide \(session.index + 1) of \(max(session.total, 1))"))
                Spacer(minLength: 8)
                DeckTimerLabel(session: session)
                Button("Reset timer") { session.perform(.resetTimer) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
            if let title = session.currentSlide?.title, !title.isEmpty {
                Text(title)
                    .mokunText(.headline)
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
            }
            notes
            HStack(spacing: 8) {
                Button { session.perform(.go(.prev)) } label: { Label("Previous slide", systemImage: "chevron.left") }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(session.index == 0)
                Button { session.perform(.go(.next)) } label: { Label("Next slide", systemImage: "chevron.right") }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(!session.hasNext)
                Spacer(minLength: 8)
                Button("End presentation") { session.perform(.end) }
                    .help("End presentation (Esc)")
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private var notes: some View {
        let text = session.currentSlide?.notes ?? ""
        ScrollView {
            Group {
                if text.isEmpty {
                    Text("No notes for this slide.")
                        .foregroundStyle(MokunTheme.inkMuted)
                } else {
                    Text(text)
                        .foregroundStyle(MokunTheme.ink)
                        .textSelection(.enabled)
                }
            }
            .font(MokunType.chrome(showsCurrent ? 20 : MokunType.body))
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxHeight: .infinity)
    }
}

/// Elapsed time of the presentation, ticking once a second.
struct DeckTimerLabel: View {
    let session: DeckPresenterSession

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(DeckPresenterClock.formatted(session.clock.elapsed(at: context.date)))
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityLabel(String(localized: "Time elapsed"))
        }
    }
}
