import SwiftUI
import UIKit
import XCTest
@testable import MokunCompanion

/// A running row's shimmering title truncates at the width it is offered: a label that sizes itself to its
/// text widens the whole open group, and every row in it runs past the screen's edge.
@MainActor
final class CompanionRailRowWidthTests: XCTestCase {
    private let longTitle = "Benchmark auf /Volumes/Archiv ausführen (Schreibzugriff nötig, 4 GiB Testdatei, dreimal)"

    private func fittedWidth(_ view: some View, width: CGFloat) -> CGFloat {
        UIHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: 200)).width
    }

    func testARunningTitleTruncatesInsteadOfWideningItsGroup() {
        for active in [false, true] {
            let group = VStack(alignment: .leading) {
                Text("Waited")
                ActivityShimmeringText(text: longTitle, font: MokunType.railTitle, active: active)
            }
            XCTAssertLessThanOrEqual(fittedWidth(group, width: 320), 320, "shimmer active: \(active)")
        }
    }

    func testAShortTitleKeepsItsOwnWidth() {
        let label = ActivityShimmeringText(text: "Waited", font: MokunType.railTitle, active: false)
        XCTAssertLessThan(fittedWidth(label, width: 320), 120)
    }
}
