import SwiftUI

extension View {
    /// The "add and index this folder?" dialog for `model` (see `FolderIndexConfirmationModel`).
    func folderIndexConfirmation(_ model: FolderIndexConfirmationModel) -> some View {
        modifier(FolderIndexConfirmationModifier(model: model))
    }
}

private struct FolderIndexConfirmationModifier: ViewModifier {
    let model: FolderIndexConfirmationModel

    func body(content: Content) -> some View {
        content.mokunAlert(
            .verbatim(model.presentation?.title ?? ""),
            isPresented: Binding(
                get: { model.isPresented },
                set: { model.sheetPresentationChanged($0) }
            )
        ) {
            Button(model.presentation?.confirmTitle ?? String(localized: "Add and index")) { model.resolve(true) }
            Button("Cancel", role: .cancel) { model.resolve(false) }
        } message: {
            if let presentation = model.presentation {
                FolderIndexPlanMessage(presentation: presentation)
            }
        }
    }
}

/// The dialog body: what the folder holds and costs, then what the index skips.
private struct FolderIndexPlanMessage: View {
    let presentation: FolderIndexPlanPresentation

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(presentation.summary)
            if presentation.isLoading {
                MokunSpinner()
            }
            ForEach(presentation.facts, id: \.self) { fact in
                Text(fact)
            }
            ForEach(presentation.notices) { notice in
                Label {
                    Text(notice.text)
                } icon: {
                    MokunSymbolImage(name: notice.systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.warning)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
