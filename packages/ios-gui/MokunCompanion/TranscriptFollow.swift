import MokunGUIKit
import SwiftUI

/// When the transcript keeps its newest line in view. It follows while the reader is at the bottom
/// and stops once they scroll away; landing back at the bottom, or sending, follows again.
enum TranscriptFollowPolicy {
    /// How far above the bottom edge still reads as "at the newest line": about one line of prose.
    static let bottomSlack: CGFloat = 48

    /// How much transcript lies below what the reader sees. `ScrollGeometry` measures the container
    /// inside its insets (the composer and the keyboard are bottom insets, the header a top one) and
    /// starts the offset at minus the top inset, so the last visible content point is
    /// `offsetY + topInset + containerHeight`. A transcript shorter than the screen has none below.
    static func distanceFromBottom(contentHeight: CGFloat, offsetY: CGFloat, containerHeight: CGFloat, topInset: CGFloat) -> CGFloat {
        max(0, contentHeight - (offsetY + topInset + containerHeight))
    }

    static func isAtBottom(contentHeight: CGFloat, offsetY: CGFloat, containerHeight: CGFloat, topInset: CGFloat) -> Bool {
        distanceFromBottom(
            contentHeight: contentHeight, offsetY: offsetY, containerHeight: containerHeight, topInset: topInset
        ) <= bottomSlack
    }

    static func distanceFromBottom(_ geometry: ScrollGeometry) -> CGFloat {
        distanceFromBottom(
            contentHeight: geometry.contentSize.height, offsetY: geometry.contentOffset.y,
            containerHeight: geometry.containerSize.height, topInset: geometry.contentInsets.top)
    }

    static func isAtBottom(_ geometry: ScrollGeometry) -> Bool {
        distanceFromBottom(geometry) <= bottomSlack
    }

    /// Only the reader's hand lets go of the bottom: a drag stops following, and a scroll that comes to
    /// rest at the bottom holds again. A rest the reader did not cause (the transcript's own scroll to
    /// the bottom, while a run keeps adding rows) never stops it. Other phases leave the choice alone.
    static func following(after phase: ScrollPhase, atBottom: Bool, current: Bool) -> Bool {
        switch phase {
        case .interacting: return false
        case .idle: return atBottom || current
        default: return current
        }
    }

    /// A fling that reaches the bottom holds again while it still glides, so it lands on a transcript
    /// still growing in time. Reaching it at rest is not the reader's doing: the rows under a resting
    /// reader can shrink past them when the lazy stack re-estimates rows it has not drawn, and that
    /// must not pull them to the end.
    static func followsOnReachingBottom(phase: ScrollPhase) -> Bool {
        phase == .decelerating
    }
}

/// The two heights that move the bottom edge away from the reader: what the transcript holds, and how
/// much of it the screen shows (the keyboard or a growing composer shrinks that).
struct TranscriptExtent: Equatable {
    var contentHeight: CGFloat
    var containerHeight: CGFloat

    /// The whole transcript is in view: it reads from the top and nothing scrolls. A jump to the bottom
    /// would push it down the screen, because an offset set from code is not clamped to the content.
    var fits: Bool { contentHeight <= containerHeight }

    init(contentHeight: CGFloat, containerHeight: CGFloat) {
        self.contentHeight = contentHeight
        self.containerHeight = containerHeight
    }

    init(_ geometry: ScrollGeometry) {
        self.init(contentHeight: geometry.contentSize.height, containerHeight: geometry.containerSize.height)
    }
}

extension TranscriptFollowPolicy {
    /// While following, a change of either height puts the bottom back in view.
    static func shouldAnchor(following: Bool, old: TranscriptExtent, new: TranscriptExtent) -> Bool {
        following && old != new
    }
}

/// The one owner of the transcript's scroll position: any change of its content height (a token,
/// a rail row, a card, the swap from live rail to finished answer) or of the visible height moves it to
/// the bottom without animation while it follows, and never while the reader is elsewhere.
///
/// The lazy stack only lays out rows for an offset it reached itself. A jump to the bottom edge set
/// from outside lands past rows it never built and shows nothing until the next drag, so every jump
/// names the tail row, which the stack resolves and builds, and a size change re-pins the bottom
/// inside the scroll view's own layout pass before the stack picks its rows.
private struct TranscriptFollow<Token: Equatable>: ViewModifier {
    /// Changes when the person sends; their own message always brings the bottom back.
    let resumeToken: Token
    @State private var position = ScrollPosition(edge: .bottom)
    @State private var following = true
    /// Far enough above the bottom for the jump button; a flag, so scrolling does not redraw per point.
    @State private var farFromBottom = false
    @State private var phase: ScrollPhase = .idle
    /// The transcript is shorter than the screen (`TranscriptExtent.fits`); until measured, a chat
    /// opens at its bottom.
    @State private var fits = false

    private var showsJump: Bool {
        !following && farFromBottom
    }

    func body(content: Content) -> some View {
        content
            .scrollPosition($position)
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(following && !fits ? .bottom : nil, for: .sizeChanges)
            .onScrollPhaseChange { _, newPhase, context in
                phase = newPhase
                following = TranscriptFollowPolicy.following(
                    after: newPhase, atBottom: TranscriptFollowPolicy.isAtBottom(context.geometry), current: following)
            }
            .onScrollGeometryChange(for: TranscriptExtent.self, of: { TranscriptExtent($0) }) { old, new in
                fits = new.fits
                guard TranscriptFollowPolicy.shouldAnchor(following: following, old: old, new: new) else { return }
                pinBottom(fits: new.fits)
            }
            .onScrollGeometryChange(for: Bool.self, of: { TranscriptFollowPolicy.isAtBottom($0) }) { _, new in
                if new, TranscriptFollowPolicy.followsOnReachingBottom(phase: phase) { following = true }
            }
            .onScrollGeometryChange(
                for: Bool.self,
                of: { JumpToLatest.isFar(distanceFromBottom: TranscriptFollowPolicy.distanceFromBottom($0)) }
            ) { _, new in farFromBottom = new }
            .onChange(of: resumeToken) { _, _ in resume() }
            .overlay(alignment: .bottom) {
                if showsJump {
                    jumpToLatest
                        .padding(.bottom, CompanionSpace.s8)
                        .transition(.opacity)
                }
            }
            .animation(CompanionMotion.quick, value: showsJump)
    }

    private func resume() {
        following = true
        pinBottom(fits: fits)
    }

    /// The newest line in view: the top of a transcript that fits, else the tail row at the bottom edge.
    private func pinBottom(fits: Bool) {
        if fits {
            position.scrollTo(edge: .top)
        } else {
            position.scrollTo(id: TranscriptTail.id, anchor: .bottom)
        }
    }

    private var jumpToLatest: some View {
        Button {
            Haptics.tap()
            resume()
        } label: {
            Image(systemName: "chevron.down")
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .frame(width: OpaqueChromeMetrics.side, height: OpaqueChromeMetrics.side)
                .background(
                    Circle()
                        .fill(CompanionTheme.panelBackground)
                        .overlay(Circle().stroke(CompanionTheme.borderSoft, lineWidth: 1))
                )
        }
        .buttonStyle(.plain)
        .hitTarget()
        .accessibilityLabel("Jump to latest")
    }
}

/// The transcript's last row, the target of every follow jump.
struct TranscriptTail: View {
    static let id = "transcript-tail"

    var body: some View {
        Color.clear.frame(height: 1).id(Self.id)
    }
}

extension View {
    func transcriptFollow<Token: Equatable>(resumeOn token: Token) -> some View {
        modifier(TranscriptFollow(resumeToken: token))
    }
}
