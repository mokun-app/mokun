import SwiftUI

/// One grip of the selection bar, named by what the element's kind offers (`DesignElementKind.barGrips`):
/// the controls of `DesignEditQuickControls` for text and color, a compact popover for the lengths.
struct DesignSelectionBarGrip: View {
    let control: DesignEditControl
    let kind: DesignElementKind
    let store: DesignEditStore

    var body: some View {
        switch control {
        case .size: DesignSizeStepper(store: store)
        case .weight: DesignBoldToggle(store: store)
        case .alignment: DesignAlignmentMenu(store: store)
        case .color, .background: DesignColorButton(store: store, kind: kind)
        case .radius: DesignLengthGrip(control: .radius, systemImage: "rectangle.roundedtop", help: "Corner radius", store: store)
        case .padding: DesignLengthGrip(control: .padding, systemImage: "square.dashed.inset.filled", help: "Inner spacing", store: store)
        case .imageReplace: DesignImageReplaceButton(store: store)
        case .imageFit: DesignImageFitMenu(store: store)
        case .altText: DesignAltTextButton(store: store)
        case .margin, .gap, .layout: EmptyView()
        }
    }
}

/// A length of the element (corner radius, padding): a toolbar button that opens its field and stepper.
struct DesignLengthGrip: View {
    let control: DesignEditControl
    let systemImage: String
    let help: LocalizedStringResource
    let store: DesignEditStore

    @State private var isPresented = false

    var body: some View {
        MokunToolbarButton(systemImage: systemImage, help: help, isActive: isPresented, size: MokunControlSize.miniIcon) {
            isPresented.toggle()
        }
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            DesignEditSpacingControls(store: store, controls: [control])
                .padding(12)
                .frame(width: 240)
        }
    }
}
