// MermaidToolbar.swift
// The toolbar row of a Mermaid block (always visible: touch has no hover), the
// "Show all" / "Show less" chip and the icon button they share.

import MokunGUIKit
import SwiftUI
import UIKit

/// An icon button with a compact face and a full-size touch target.
struct MermaidIconButton: View {
    let systemImage: String
    let label: String
    var isActive = false
    var action: () -> Void = {}

    /// Smallest comfortable touch target (HIG).
    static let hitTarget: CGFloat = 44
    private static let face: CGFloat = 32

    var body: some View {
        Button(action: action) { face }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(label))
            .accessibilityAddTraits(isActive ? .isSelected : [])
    }

    /// The glyph without its button, for use as a `Menu` label.
    var face: some View {
        Image(systemName: systemImage)
            .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
            .foregroundStyle(isActive ? CompanionTheme.ink : CompanionTheme.inkSecondary)
            .frame(width: Self.face, height: Self.face)
            .background(isActive ? CompanionTheme.chromeFill : .clear, in: RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous))
            .frame(width: Self.hitTarget, height: Self.hitTarget)
            .contentShape(Rectangle())
    }
}

struct MermaidToolbar: View {
    let code: String
    let theme: MermaidTheme
    /// Nil when the diagram could not be drawn: only copy remains.
    let diagram: MermaidDiagram?
    @Binding var showsCode: Bool
    let openViewer: () -> Void

    @State private var copied = false

    var body: some View {
        HStack(spacing: CompanionSpace.s0) {
            Spacer(minLength: 0)
            if diagram != nil {
                MermaidIconButton(
                    systemImage: "point.3.connected.trianglepath.dotted",
                    label: String(localized: "Show diagram"),
                    isActive: !showsCode
                ) { showsCode = false }
                MermaidIconButton(
                    systemImage: "chevron.left.forwardslash.chevron.right",
                    label: String(localized: "Show source"),
                    isActive: showsCode
                ) { showsCode = true }
            }
            MermaidIconButton(
                systemImage: copied ? "checkmark" : "doc.on.doc",
                label: String(localized: "Copy diagram source"),
                action: copySource
            )
            if let diagram {
                MermaidExportMenu(diagram: diagram, theme: theme) {
                    MermaidIconButton(systemImage: "square.and.arrow.up", label: String(localized: "Export diagram")).face
                }
                MermaidIconButton(
                    systemImage: "arrow.up.left.and.arrow.down.right",
                    label: String(localized: "Open in viewer"),
                    action: openViewer
                )
            }
        }
        .padding(.horizontal, CompanionSpace.s4)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }

    private func copySource() {
        UIPasteboard.general.string = code
        copied = true
    }
}

/// "Show all" / "Show less".
struct MermaidToggleChip: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: CompanionSpace.s4) {
                Image(systemName: systemImage)
                    .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
            }
            .foregroundStyle(CompanionTheme.inkSecondary)
            .padding(.horizontal, CompanionSpace.s12)
            .frame(minHeight: 32)
            .background(CompanionTheme.chromeRaised, in: Capsule(style: .continuous))
            .overlay(Capsule(style: .continuous).stroke(CompanionTheme.borderSoft, lineWidth: 1))
            .frame(minHeight: MermaidIconButton.hitTarget)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
