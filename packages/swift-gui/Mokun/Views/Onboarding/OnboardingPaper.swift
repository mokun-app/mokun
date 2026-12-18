// Views/Onboarding/OnboardingPaper.swift
// The riso print of the welcome: a paper panel with a fine deterministic grain, the Mokun cup on it
// and a print-brown edge. The same cup, small, signs off the last step.

import SwiftUI

/// The cup, drawn from the vector asset at `size`.
struct OnboardingCup: View {
    let size: CGFloat

    var body: some View {
        Image("riso-cup")
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

struct OnboardingPaperPanel: View {
    static let width: CGFloat = 420

    var body: some View {
        ZStack {
            MokunTheme.printPaper
            OnboardingPaperGrain()
            OnboardingCup(size: 290).offset(y: 20)
        }
        .frame(width: Self.width)
        .frame(maxHeight: .infinity)
        .overlay(alignment: .trailing) {
            Rectangle().fill(MokunTheme.printEdge).frame(width: 2)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

/// Specks of print ink, the same on every launch and every size class: a seeded generator, no randomness.
struct OnboardingPaperGrain: View {
    var body: some View {
        Canvas { context, size in
            var generator = GrainGenerator(seed: 0x4D4F_4B55_4E)
            let specks = Int(size.width * size.height / 40)
            for _ in 0..<specks {
                let x = generator.next() * size.width
                let y = generator.next() * size.height
                let diameter = 0.6 + generator.next() * 0.9
                let strength = 0.03 + generator.next() * 0.08
                let rect = CGRect(x: x, y: y, width: diameter, height: diameter)
                context.fill(Path(ellipseIn: rect), with: .color(MokunTheme.printEdge.opacity(strength)))
            }
        }
        .allowsHitTesting(false)
    }
}

/// SplitMix64 mapped to `0..<1`.
private struct GrainGenerator {
    private var state: UInt64

    init(seed: UInt64) { state = seed }

    mutating func next() -> Double {
        state &+= 0x9E37_79B9_7F4A_7C15
        var mixed = state
        mixed = (mixed ^ (mixed >> 30)) &* 0xBF58_476D_1CE4_E5B9
        mixed = (mixed ^ (mixed >> 27)) &* 0x94D0_49BB_1331_11EB
        mixed ^= mixed >> 31
        return Double(mixed >> 11) / Double(1 << 53)
    }
}
