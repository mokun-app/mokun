// Views/Import/ImportFlowView.swift
// The import screens in one scrolling column: onboarding's "bring" step and the Settings sheet
// both host this view and give the model their own `onFinished`.

import SwiftUI

struct ImportFlowView: View {
    @Bindable var model: ImportFlowModel
    /// The sheet keeps a narrow margin; onboarding's content area asks for its own.
    var horizontalInset = OnboardingMetrics.sideInset
    var topInset: CGFloat = 8

    var body: some View {
        ScrollView(.vertical) {
            Group {
                switch model.stage {
                case .chooser: ImportChooserView(model: model)
                case .paste: ImportPasteView(model: model)
                case .archive: ImportArchiveView(model: model)
                case .review: ImportReviewView(model: model)
                }
            }
            .frame(maxWidth: OnboardingMetrics.columnWidth)
            .padding(.horizontal, horizontalInset)
            .padding(.top, topInset)
            .padding(.bottom, 24)
            .frame(maxWidth: .infinity)
        }
        .mokunScrollCue()
        .id(model.stage)
    }
}
