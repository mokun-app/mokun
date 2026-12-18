import SwiftUI
import AppKit

// MARK: - Building blocks

extension View {
    func overviewCard() -> some View {
        background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
                .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.subtleFill), radius: 6, y: 2)
        )
    }
}

/// A plan step on the `row` rung: the running step in ink and the todo apricot, the others quieter by state.
struct OverviewTodoRow: View {
    let text: String
    let status: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            icon
                .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                .frame(width: 16)
            Text(text)
                .font(MokunTier.row.font(weight: status == "in_progress" ? .medium : .regular))
                .foregroundStyle(ink)
                .strikethrough(status == "cancelled", color: MokunTheme.inkMuted)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 6)
    }

    private var ink: Color {
        switch status {
        case "in_progress": return MokunTier.row.ink
        case "pending": return MokunTheme.inkSecondary
        default: return MokunTheme.inkMuted
        }
    }

    @ViewBuilder
    private var icon: some View {
        switch status {
        case "completed":
            Image(systemName: "checkmark.circle.fill").foregroundStyle(MokunTheme.success)
                .mokunStatus(.done)
        case "in_progress":
            Image(systemName: "circle.dotted.circle").foregroundStyle(MokunTheme.todoProgress)
                .mokunSymbolPulse()
                .mokunStatus(.running)
        case "cancelled":
            Image(systemName: "minus.circle").foregroundStyle(MokunTheme.inkMuted)
                .mokunStatus(.stopped)
        default:
            Image(systemName: "circle").foregroundStyle(MokunTheme.inkMuted)
                .mokunStatus(.pending)
        }
    }
}

struct OverviewSearchField: View {
    @Binding var text: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            TextField("Filter files", text: $text)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
        }
        .padding(.horizontal, 10)
        .frame(height: 32)
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid), in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
        )
    }
}


/// Nothing to show yet: the plan, files and sources collect here as Mokun works.
struct OverviewEmptyHero: View {
    var body: some View {
        VStack(spacing: 14) {
            ZStack {
                heroTile("doc.richtext", tint: .blue).rotationEffect(.degrees(-10)).offset(x: -30, y: 6)
                heroTile("globe", tint: .teal).rotationEffect(.degrees(10)).offset(x: 30, y: 6)
                heroTile("checklist", tint: MokunTheme.accent)
            }
            .frame(height: 72)
            VStack(spacing: 6) {
                Text("Nothing here yet")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text("As Mokun works, its plan, the files it creates and the sources it reads collect here.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 28)
        .frame(maxWidth: .infinity)
        .overviewCard()
        .padding(.top, 24)
    }

    private func heroTile(_ icon: String, tint: Color) -> some View {
        MokunSymbolImage(name: icon, pointSize: MokunIconSize.prominent, weight: .semibold)
            .foregroundStyle(tint)
            .frame(width: 52, height: 52)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .fill(tint.opacity(MokunOpacity.tint))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
                    .mokunElevation(.raised)
            )
    }
}
