// Chat/ComposerDictationPill.swift
// The composer's microphone control. Idle it is a mic button; while
// recording it becomes an accent pill with a live waveform, the elapsed time
// and a stop square — tapping the pill stops. Recording is not an error, so
// nothing here is red.

import SwiftUI

enum DictationElapsed {
    /// "m:ss", minutes unpadded; negative input reads as zero.
    static func text(seconds: TimeInterval) -> String {
        let whole = max(0, Int(seconds))
        return "\(whole / 60):" + String(format: "%02d", whole % 60)
    }
}

enum DictationWaveform {
    static let barCount = 6
    static let restingHeight: CGFloat = 4
    static let peakHeight: CGFloat = 16

    /// Newest level last; shorter histories pad with silence at the leading side.
    static func barHeights(history: [Float]) -> [CGFloat] {
        let padded = Array(repeating: Float(0), count: max(0, barCount - history.count))
            + history.suffix(barCount)
        return padded.map { restingHeight + CGFloat(min(1, max(0, $0))) * (peakHeight - restingHeight) }
    }
}

struct ComposerDictationControl: View {
    let isRecording: Bool
    let level: Float
    let startedAt: Date?
    let onToggle: () -> Void

    var body: some View {
        if isRecording {
            ComposerDictationPill(level: level, startedAt: startedAt, onStop: onToggle)
        } else {
            Button(action: onToggle) {
                MokunSymbolImage(name: "mic", pointSize: MokunIconSize.toolbar, weight: .medium)
            }
            .buttonStyle(MokunIconButtonStyle(size: MokunControlSize.regularIcon, cornerRadius: MokunRadius.control))
            .focusable(false)
            .help("Dictate")
            .accessibilityLabel("Dictate")
        }
    }
}

private struct ComposerDictationPill: View {
    let level: Float
    let startedAt: Date?
    let onStop: () -> Void

    @State private var history: [Float] = []

    var body: some View {
        Button(action: onStop) {
            HStack(spacing: 8) {
                waveform
                elapsed
                RoundedRectangle(cornerRadius: MokunRadius.glyph, style: .continuous)
                    .fill(MokunTheme.accent)
                    .frame(width: 8, height: 8)
            }
            .padding(.horizontal, 10)
            .frame(height: MokunControlSize.regularIcon)
            .background(Capsule(style: .continuous).fill(MokunTheme.accent.opacity(MokunOpacity.tint)))
            .overlay(Capsule(style: .continuous).strokeBorder(MokunTheme.accentFill.opacity(MokunOpacity.faint), lineWidth: 1))
            .clipShape(Capsule(style: .continuous))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.plain)
        .focusable(false)
        .background(
            TimelineView(.periodic(from: .now, by: 0.1)) { context in
                Color.clear.onChange(of: context.date) { _, _ in
                    history = Array((history + [level]).suffix(DictationWaveform.barCount))
                }
            }
        )
        .help("Stop dictation")
        .accessibilityLabel("Stop dictation")
    }

    private var waveform: some View {
        HStack(spacing: 2) {
            ForEach(Array(DictationWaveform.barHeights(history: history).enumerated()), id: \.offset) { _, height in
                Capsule(style: .continuous)
                    .fill(MokunTheme.accent)
                    .frame(width: 3, height: height)
            }
        }
        .frame(height: DictationWaveform.peakHeight)
        .animation(MokunMotion.quick, value: history)
        .accessibilityHidden(true)
    }

    private var elapsed: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let seconds = startedAt.map { context.date.timeIntervalSince($0) } ?? 0
            Text(DictationElapsed.text(seconds: seconds))
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.accent)
        }
    }
}
