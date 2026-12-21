import SwiftUI

/// A view that slides the same way as `SlideMorphText` when its `key` changes: the old one, drawn from the
/// value it had, lifts and fades where it stood, the new one drops in. While the key stays, the view is
/// updated in place (a line inside may still morph its own words); an unchanged key does not move.
public struct SlideSwap<Value: Equatable, Key: Equatable, Content: View>: View {
    private struct Leaving: Identifiable {
        let id: Int
        let value: Value
    }

    let value: Value
    let key: (Value) -> Key
    let content: (Value) -> Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var generation = 0
    @State private var leaving: [Leaving] = []

    public init(
        _ value: Value, key: @escaping (Value) -> Key, @ViewBuilder content: @escaping (Value) -> Content
    ) {
        self.value = value
        self.key = key
        self.content = content
    }

    public var body: some View {
        content(value)
            .modifier(SlideEnter(animated: generation > 0 && !reduceMotion))
            .id(generation)
            .overlay {
                ForEach(leaving) { item in
                    content(item.value)
                        .modifier(SlideLeave())
                        .task {
                            try? await Task.sleep(for: .seconds(SlideMotionTokens.outDuration))
                            leaving.removeAll { $0.id == item.id }
                        }
                }
            }
            .onChange(of: value) { old, new in
                guard key(old) != key(new) else { return }
                generation += 1
                if !reduceMotion { leaving.append(Leaving(id: generation, value: old)) }
            }
    }
}

extension SlideSwap where Key == Value {
    /// Every change of `value` slides (a glyph).
    public init(_ value: Value, @ViewBuilder content: @escaping (Value) -> Content) {
        self.init(value, key: { $0 }, content: content)
    }
}
