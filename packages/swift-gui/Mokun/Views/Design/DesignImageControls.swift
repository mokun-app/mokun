import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// The controls of a picked picture, shared by the selection bar and the page panel's Image section:
/// another file in its place, how it fills its box, its description for screen readers.

/// The modal "choose a picture" panel: the file types the runtime takes as a web image.
enum DesignImagePicker {
    @MainActor
    static func choose() -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.png, .jpeg, .webP, .gif] + ["avif"].compactMap { UTType(filenameExtension: $0) }
        panel.prompt = String(localized: "Choose")
        return panel.runModal() == .OK ? panel.url : nil
    }
}

/// "Replace": the user picks a file and it takes the picture's place.
struct DesignImageReplaceButton: View {
    let store: DesignEditStore

    var body: some View {
        MokunToolbarLabelButton(
            title: "Replace", systemImage: "photo", help: "Replace this picture with another file"
        ) {
            guard let url = DesignImagePicker.choose() else { return }
            Task { await store.images.replace(with: url) }
        }
        .disabled(store.images.isWorking)
    }
}

/// A menu button that shows how the picture fills its box: Fill or Fit, a check on the current one.
struct DesignImageFitMenu: View {
    let store: DesignEditStore

    var body: some View {
        let current = store.target?.image.flatMap { store.images.fit(of: $0) }
        MokunMenuButton(
            content: {
                ForEach(DesignImageFit.allCases) { choice in
                    Button { store.images.setFit(choice) } label: {
                        Label(choice.title, systemImage: choice == current ? "checkmark" : choice.symbol)
                    }
                }
            },
            label: {
                MokunSymbolImage(name: (current ?? .fill).symbol, pointSize: MokunIconSize.control, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                    .contentShape(Rectangle())
            },
            help: String(localized: "How the picture fills its box")
        )
        .accessibilityLabel("How the picture fills its box")
    }
}

/// "Alt text": a small popover with the description; Return saves it.
struct DesignAltTextButton: View {
    let store: DesignEditStore

    @State private var isPresented = false
    @State private var text = ""

    var body: some View {
        MokunToolbarButton(
            systemImage: "text.below.photo", help: "Alt text", isActive: isPresented, size: MokunControlSize.miniIcon
        ) {
            if let image = store.target?.image { text = store.images.alt(of: image) }
            isPresented.toggle()
        }
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            TextField(String(localized: "Describe the picture for screen readers"), text: $text)
                .mokunTextFieldChrome(height: MokunButtonSize.compact.height)
                .onSubmit {
                    let described = text
                    isPresented = false
                    Task { await store.images.setAlt(described) }
                }
                .padding(12)
                .frame(width: 300)
        }
    }
}
