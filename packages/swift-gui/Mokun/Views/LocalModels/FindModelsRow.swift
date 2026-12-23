// Views/LocalModels/FindModelsRow.swift
// One model in the list of "Find models": who made it, what it can do and how many people use it.

import SwiftUI

struct FindModelsRow: View {
    let result: LocalSearchResult
    let makers: ModelMakers
    let isSelected: Bool
    let onSelect: () -> Void

    var body: some View {
        Button(action: onSelect) {
            HStack(alignment: .top, spacing: 10) {
                ModelMakerLogo(maker: result.maker, model: result.name, makers: makers)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 8) {
                        Text(result.name)
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Spacer(minLength: 0)
                        ForEach(LocalModelAbility.of(result)) { ability in
                            MokunSymbolImage(name: ability.symbol, pointSize: MokunIconSize.caption, weight: .medium)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .help(ability.title)
                                .accessibilityLabel(Text(ability.title))
                        }
                    }
                    if let description = result.description {
                        Text(description)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                    HStack(spacing: 8) {
                        Text(LocalModelText.origin(result, makers: makers))
                        Spacer(minLength: 0)
                        standing
                    }
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                }
                .lineLimit(1)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isSelected ? MokunTheme.sidebarSelectedFill : .clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    /// What decides whether it is worth a look: that it cannot run or be had here, else how many use it.
    @ViewBuilder private var standing: some View {
        if result.fit == .tooLarge {
            LocalModelFitLabel(fit: .tooLarge)
        } else if let packing = result.packings.first {
            HStack(spacing: 4) {
                MokunSymbolImage(name: packing.gated ? "lock" : "arrow.down.to.line", pointSize: MokunIconSize.tiny, weight: .medium)
                    .accessibilityHidden(true)
                if packing.gated {
                    Text("Needs access", comment: "Model on Hugging Face whose maker wants to be asked first")
                } else {
                    Text(verbatim: LocalModelText.count(packing.downloads))
                        .monospacedDigit()
                        .accessibilityLabel(Text(LocalModelText.downloads(packing.downloads)))
                }
            }
            .fixedSize()
        }
    }
}

/// What a model can do beyond writing text.
enum LocalModelAbility: String, Identifiable {
    case images, tools, thinking

    var id: String { rawValue }

    static func of(_ result: LocalSearchResult) -> [LocalModelAbility] {
        [result.images ? .images : nil, result.tools ? .tools : nil, result.thinking ? .thinking : nil].compactMap { $0 }
    }

    var symbol: String {
        switch self {
        case .images: "eye"
        case .tools: "wrench"
        case .thinking: "lightbulb"
        }
    }

    var title: String {
        switch self {
        case .images: String(localized: "Images")
        case .tools: String(localized: "Tools")
        case .thinking: String(localized: "localModel.thinking", defaultValue: "Thinking", comment: "What a model can do: think before it answers")
        }
    }
}
