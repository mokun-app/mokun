import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Client half of `contracts/categorical-tints.json`; Tauri's `tokens.test.ts`
/// asserts the same git-status and file-kind roles.
final class CategoricalTintsTests: XCTestCase {
    private struct Contract: Decodable {
        struct FileKinds: Decodable {
            let `default`: String
            let byExtension: [String: String]
        }
        let gitStatus: [String: String]
        let fileKinds: FileKinds
    }

    private func contract() throws -> Contract {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/categorical-tints.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    private func role(_ name: String) throws -> Color {
        switch name {
        case "accent": return MokunTheme.accent
        case "success": return MokunTheme.success
        case "danger": return MokunTheme.danger
        case "warning": return MokunTheme.warning
        case "muted": return MokunTheme.inkMuted
        case "purple": return MokunTheme.tintPurple
        default: throw XCTSkip("unknown tint role \(name)")
        }
    }

    private func assertSame(_ actual: Color, _ expected: Color, _ label: String) {
        for name in [NSAppearance.Name.aqua, .darkAqua] {
            let appearance = NSAppearance(named: name)!
            var pair: [[CGFloat]] = []
            for color in [actual, expected] {
                appearance.performAsCurrentDrawingAppearance {
                    let c = NSColor(color).usingColorSpace(.sRGB)!
                    pair.append([c.redComponent, c.greenComponent, c.blueComponent, c.alphaComponent])
                }
            }
            XCTAssertEqual(pair[0], pair[1], "\(label) \(name.rawValue)")
        }
    }

    func testGitStatusTintsMatchTheContract() throws {
        for (code, name) in try contract().gitStatus {
            assertSame(GitPathStatus(porcelainPrefix: code).color, try role(name), "git \(code)")
        }
    }

    func testFileKindTintsMatchTheContract() throws {
        let kinds = try contract().fileKinds
        for (ext, name) in kinds.byExtension {
            assertSame(FileKindTint.color(forFileName: "a.\(ext)"), try role(name), "file \(ext)")
        }
        assertSame(FileKindTint.color(forFileName: "a.txt"), try role(kinds.default), "file default")
    }
}
