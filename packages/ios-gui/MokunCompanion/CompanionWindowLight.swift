import SwiftUI

/// The canvas behind a screen, as the Mac's two tones: the sheet a conversation is read on, with one
/// barely visible accent wash behind the composer, or the plain ground the lists and grouped pages sit on.
/// Static, no blur.
struct CompanionWindowLight: View {
    enum Tone { case sheet, ground }

    var tone: Tone = .sheet
    @Environment(\.colorScheme) private var colorScheme

    /// One soft pool: an ellipse `size` (fractions of the screen) at `center`, fading out by 70 % of its radius.
    private struct Pool {
        let alpha: Double
        let center: UnitPoint
        let size: CGSize
    }

    /// The accent wash of the Mac's shell behind the composer: 5.5 % / 4 %.
    /// @provenance design
    private var composerPool: Pool {
        Pool(alpha: colorScheme == .dark ? 0.04 : 0.055, center: UnitPoint(x: 0.5, y: 1), size: CGSize(width: 0.85, height: 0.22))
    }

    var body: some View {
        ZStack {
            switch tone {
            case .sheet:
                CompanionTheme.windowBackground
                wash(composerPool)
            case .ground:
                CompanionTheme.sidebarBackground
            }
        }
        .clipped()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func wash(_ pool: Pool) -> some View {
        GeometryReader { proxy in
            EllipticalGradient(
                colors: [CompanionTheme.accentFill.opacity(pool.alpha), .clear],
                center: .center,
                startRadiusFraction: 0,
                endRadiusFraction: 0.35
            )
            .frame(width: proxy.size.width * pool.size.width * 2, height: proxy.size.height * pool.size.height * 2)
            .position(x: proxy.size.width * pool.center.x, y: proxy.size.height * pool.center.y)
        }
    }
}

/// Applies the lit canvas + accent tint to a screen. Root views call this so every surface shares
/// the Mac app's window.
struct CompanionSurface: ViewModifier {
    func body(content: Content) -> some View {
        content
            .tint(CompanionTheme.ink)
            .companionBackground()
    }
}

extension View {
    func companionSurface() -> some View { modifier(CompanionSurface()) }

    /// The sheet tone behind the view, under the safe areas; the one spelling of the reading background.
    func companionBackground() -> some View {
        background(CompanionWindowLight().ignoresSafeArea())
    }

    /// The ground tone behind lists and grouped pages, whose rows and cards are the raised surfaces.
    func companionGroundBackground() -> some View {
        background(CompanionWindowLight(tone: .ground).ignoresSafeArea())
    }
}
