import XCTest
@testable import MokunGUIKit

final class ArtifactFileGlyphTests: XCTestCase {
    func testKnownCodeAndConfigTypesGetTheirOwnGlyph() {
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "App.swift"), "swift")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "index.tsx"), "curlybraces")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "Localizable.xcstrings"), "doc.text")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "project.pbxproj"), "doc.text")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "Info.plist"), "doc.text")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "Podfile.lock"), "lock")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "logo.SVG"), "photo")
    }

    func testDotfilesAndExtensionlessNames() {
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "Dockerfile"), "shippingbox")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "Makefile"), "hammer")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: ".env.local"), "key")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: ".gitignore"), "arrow.triangle.branch")
    }

    func testUnknownNamesFallBackToPlainDocument() {
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "notes.zzz"), "doc")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: ".prettierrc"), "doc")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "CODEOWNERS"), "doc")
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: ""), "doc")
    }

    func testFamilyGlyphForTypesWithoutSpecificEntry() {
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "deck.pptx"), ArtifactFileKind.presentation.icon)
        XCTAssertEqual(ArtifactFileKind.glyph(forFileName: "report.pdf"), ArtifactFileKind.pdf.icon)
    }
}
