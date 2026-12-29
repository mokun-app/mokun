import SwiftUI

/// Where a style change of the picked element goes: only there, or to every element like it. Nothing
/// when there is no other one. Mirrors Tauri `DesignAlikeScope.tsx`.
struct DesignAlikeScopeView: View {
    let store: DesignEditStore

    @FocusState private var hasKeyboard: Bool
    @State private var isHovered = false

    var body: some View {
        if let found = store.alike.found, store.alike.isOffered {
            if let refusal = found.refusal {
                caption(refusal)
            } else {
                choice(found)
            }
        }
    }

    private func choice(_ found: DesignAlikeElements) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            caption(String(localized: "Apply changes to"))
            MokunSegmentedControl(
                segments: [
                    segment(false, String(localized: "Only this one")),
                    segment(true, String(localized: "All \(found.selectors.count)"))
                ],
                selection: store.alike.all,
                fillsWidth: true,
                accessibilityLabel: "Apply changes to"
            ) { store.setAlikeAll($0) }
            .focused($hasKeyboard)
            if store.alike.all, found.kept > 0 {
                caption(String(localized: "\(found.kept) set differently, left as is"))
            }
        }
        .onHover {
            isHovered = $0
            store.peekAlike(isHovered || hasKeyboard)
        }
        .onChange(of: hasKeyboard) { store.peekAlike(isHovered || hasKeyboard) }
        .onDisappear { store.peekAlike(false) }
    }

    private func segment(_ all: Bool, _ title: String) -> MokunSegmentedControl<Bool>.Segment {
        .init(value: all, title: .verbatim(title), help: .verbatim(title))
    }

    private func caption(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }
}
