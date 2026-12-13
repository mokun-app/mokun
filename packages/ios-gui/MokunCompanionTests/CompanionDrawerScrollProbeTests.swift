import SwiftUI
import UIKit
import XCTest
@testable import MokunCompanion

/// The probe finds the UIScrollView behind a SwiftUI `ScrollView(.horizontal)`, the way a markdown table
/// sits in a chat, and reads whether it can still scroll toward its start.
@MainActor
final class CompanionDrawerScrollProbeTests: XCTestCase {
    private var window: UIWindow?

    override func tearDown() {
        window?.isHidden = true
        window = nil
        super.tearDown()
    }

    private func hostTable() throws -> (UIWindow, UIScrollView) {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        let table = ScrollView(.horizontal) {
            HStack(spacing: 0) {
                ForEach(0..<6) { column in Text("Column \(column)").frame(width: 160, height: 44) }
            }
        }
        .frame(height: 44)
        window.rootViewController = UIHostingController(rootView: VStack { table; Spacer() })
        window.makeKeyAndVisible()
        window.layoutIfNeeded()
        self.window = window
        let scroll = try XCTUnwrap(Self.scrollViews(in: window).first { $0.contentSize.width > $0.bounds.width })
        return (window, scroll)
    }

    private static func scrollViews(in view: UIView) -> [UIScrollView] {
        ((view as? UIScrollView).map { [$0] } ?? []) + view.subviews.flatMap { scrollViews(in: $0) }
    }

    func testATableScrolledAwayFromItsStartKeepsTheDrag() throws {
        let (window, scroll) = try hostTable()
        let point = scroll.convert(CGPoint(x: 40, y: 22), to: window)
        XCTAssertFalse(DrawerScrollProbe.contentKeepsRightwardDrag(at: point, in: window), "at its start")
        scroll.contentOffset.x = 200
        XCTAssertTrue(DrawerScrollProbe.contentKeepsRightwardDrag(at: point, in: window))
    }

    /// The closed drawer lies behind the chat card: its scroll views are not what the finger is on.
    func testAScrollerCoveredByAFrontViewDoesNotCount() throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        self.window = window
        let root = try XCTUnwrap(window.rootViewController?.view)
        let behind = UIScrollView(frame: root.bounds)
        behind.contentSize = CGSize(width: 900, height: 844)
        behind.contentOffset.x = 200
        root.addSubview(behind)
        let point = CGPoint(x: 40, y: 400)
        XCTAssertTrue(DrawerScrollProbe.contentKeepsRightwardDrag(at: point, in: window))
        let card = UIScrollView(frame: root.bounds)
        card.contentSize = CGSize(width: 390, height: 2000)
        root.addSubview(card)
        XCTAssertFalse(DrawerScrollProbe.contentKeepsRightwardDrag(at: point, in: window))
    }

    func testAPointBesideTheTableOpensTheDrawer() throws {
        let (window, scroll) = try hostTable()
        scroll.contentOffset.x = 200
        XCTAssertFalse(DrawerScrollProbe.contentKeepsRightwardDrag(at: CGPoint(x: 40, y: 600), in: window))
    }
}
