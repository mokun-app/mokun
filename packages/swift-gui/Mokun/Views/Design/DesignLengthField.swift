import SwiftUI

/// One length of the picked element, typed: it is written on Return or when the field is left, and a value
/// the property cannot take goes back to what the element has, with a line that says so.
/// Mirrors Tauri `DesignBoxFields.tsx` / `DesignSizeStepper.tsx`.
struct DesignLengthField: View {
    let title: String
    let property: String
    let store: DesignEditStore
    var bare = false

    /// What is being typed, and the element it is typed for.
    @State private var draft: (selector: String?, text: String)?
    @State private var refused: String?
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            TextField(title, text: Binding(
                get: { draft?.text ?? shown },
                set: { draft = (store.target?.anchor.selector, $0); refused = nil }
            ))
            .mokunTextFieldChrome(height: MokunControlSize.compactIcon)
            .focused($focused)
            .onSubmit(commit)
            .onChange(of: focused) { _, now in if !now { commit() } }
            .onDisappear(perform: commit)
            .accessibilityLabel(title)
            .help(title)
            if let refused {
                Text("“\(refused)” is not a length")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var shown: String { DesignLengthInput.display(store.styleValue(property), bare: bare) }

    private func commit() {
        guard let typed = draft else { return }
        draft = nil
        // Typed for another element, or left as it was.
        guard typed.selector == store.target?.anchor.selector, typed.text != shown, !typed.text.isEmpty else { return }
        let current = store.styleValue(property)
        guard let css = DesignLengthInput.css(typed.text, current: current, property: property) else {
            refused = typed.text
            return
        }
        if css != current { store.setStyle(property, css) }
    }
}
