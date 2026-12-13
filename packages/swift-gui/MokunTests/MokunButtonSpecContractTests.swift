import Foundation
import XCTest
@testable import Mokun

/// Client half of `contracts/button-spec.json`; Tauri's `button-spec.test.tsx`
/// asserts the same table.
final class MokunButtonSpecContractTests: XCTestCase {
    private struct Contract: Decodable {
        struct Size: Decodable {
            let height: Double
            let paddingX: Double
        }
        struct Text: Decodable {
            let gap: Double
            let glyph: Double
            let radius: Double
        }
        struct Primary: Decodable {
            let gloss, glossPressed, rim, shadow, shadowPressed, disabledFill, disabledLabel: Double
        }
        struct Secondary: Decodable {
            let fill, fillPressed, stroke, disabled: Double
        }
        struct DangerIcon: Decodable {
            let size, radius, label, labelPressed, fill, fillPressed, stroke: Double
        }
        struct Toolbar: Decodable {
            let size, radius, labelledPaddingX, gap, hover, pressed, active, activePressed, disabled, separator: Double
        }
        let text: Text
        let sizes: [String: Size]
        let primary: Primary
        let secondary: Secondary
        let dangerIcon: DangerIcon
        let toolbar: Toolbar
    }

    private func contract() throws -> Contract {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/button-spec.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    func testEverySizeStepMatchesTheContract() throws {
        let sizes = try contract().sizes
        let steps: [(String, MokunButtonSize)] = [
            ("mini", .mini), ("compact", .compact), ("medium", .medium),
            ("regular", .regular), ("large", .large), ("hero", .hero)
        ]
        XCTAssertEqual(Set(sizes.keys), Set(steps.map(\.0)))
        XCTAssertEqual(steps.count, MokunButtonSize.allCases.count)
        for (name, step) in steps {
            XCTAssertEqual(Double(step.height), sizes[name]?.height, name)
            XCTAssertEqual(Double(step.horizontalPadding), sizes[name]?.paddingX, name)
        }
    }

    func testTextAndStateLayersMatchTheContract() throws {
        let spec = try contract()
        XCTAssertEqual(Double(MokunButtonSpec.Text.gap), spec.text.gap)
        XCTAssertEqual(Double(MokunButtonSpec.Text.glyph), spec.text.glyph)
        XCTAssertEqual(Double(MokunButtonSpec.Text.radius), spec.text.radius)

        XCTAssertEqual(MokunButtonSpec.Primary.gloss, spec.primary.gloss)
        XCTAssertEqual(MokunButtonSpec.Primary.glossPressed, spec.primary.glossPressed)
        XCTAssertEqual(MokunButtonSpec.Primary.rim, spec.primary.rim)
        XCTAssertEqual(MokunButtonSpec.Primary.shadow, spec.primary.shadow)
        XCTAssertEqual(MokunButtonSpec.Primary.shadowPressed, spec.primary.shadowPressed)
        XCTAssertEqual(MokunButtonSpec.Primary.disabledFill, spec.primary.disabledFill)
        XCTAssertEqual(MokunButtonSpec.Primary.disabledLabel, spec.primary.disabledLabel)

        XCTAssertEqual(MokunButtonSpec.Secondary.fill, spec.secondary.fill)
        XCTAssertEqual(MokunButtonSpec.Secondary.fillPressed, spec.secondary.fillPressed)
        XCTAssertEqual(MokunButtonSpec.Secondary.stroke, spec.secondary.stroke)
        XCTAssertEqual(MokunButtonSpec.Secondary.disabled, spec.secondary.disabled)

        XCTAssertEqual(Double(MokunButtonSpec.DangerIcon.size), spec.dangerIcon.size)
        XCTAssertEqual(Double(MokunButtonSpec.DangerIcon.radius), spec.dangerIcon.radius)
        XCTAssertEqual(MokunButtonSpec.DangerIcon.label, spec.dangerIcon.label)
        XCTAssertEqual(MokunButtonSpec.DangerIcon.labelPressed, spec.dangerIcon.labelPressed)
        XCTAssertEqual(MokunButtonSpec.DangerIcon.fill, spec.dangerIcon.fill)
        XCTAssertEqual(MokunButtonSpec.DangerIcon.fillPressed, spec.dangerIcon.fillPressed)
        XCTAssertEqual(MokunButtonSpec.DangerIcon.stroke, spec.dangerIcon.stroke)

        XCTAssertEqual(Double(MokunButtonSpec.Toolbar.size), spec.toolbar.size)
        XCTAssertEqual(Double(MokunButtonSpec.Toolbar.radius), spec.toolbar.radius)
        XCTAssertEqual(Double(MokunButtonSpec.Toolbar.labelledPaddingX), spec.toolbar.labelledPaddingX)
        XCTAssertEqual(Double(MokunButtonSpec.Toolbar.gap), spec.toolbar.gap)
        XCTAssertEqual(MokunButtonSpec.Toolbar.hover, spec.toolbar.hover)
        XCTAssertEqual(MokunButtonSpec.Toolbar.pressed, spec.toolbar.pressed)
        XCTAssertEqual(MokunButtonSpec.Toolbar.active, spec.toolbar.active)
        XCTAssertEqual(MokunButtonSpec.Toolbar.activePressed, spec.toolbar.activePressed)
        XCTAssertEqual(MokunButtonSpec.Toolbar.disabled, spec.toolbar.disabled)
        XCTAssertEqual(MokunButtonSpec.Toolbar.separator, spec.toolbar.separator)
    }
}
