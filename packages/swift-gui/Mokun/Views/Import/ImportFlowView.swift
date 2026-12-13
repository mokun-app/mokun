// Views/Import/ImportFlowView.swift
// The import screens in one scrolling column: onboarding's "bring" step and the Settings sheet
// both host this view and give the model their own `onFinished`.

import SwiftUI

struct ImportFlowView: View {
    @Bindable var model: ImportFlowModel

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            Group {
                switch model.stage {
                case .chooser: ImportChooserView(model: model)
                case .paste: ImportPasteView(model: model)
                case .archive: ImportArchiveView(model: model)
                case .review: ImportReviewView(model: model)
                }
            }
            .frame(maxWidth: OnboardingMetrics.columnWidth)
            .padding(.horizontal, OnboardingMetrics.sideInset)
            .padding(.top, 8)
            .padding(.bottom, 24)
            .frame(maxWidth: .infinity)
        }
        .id(model.stage)
    }
}
