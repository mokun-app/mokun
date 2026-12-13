import XCTest
@testable import MokunCompanion

final class CompanionDraftAttachmentTests: XCTestCase {
    func testSummaryTellsImagesFromDocuments() {
        let photo = DraftAttachment(filename: "photo-1.jpg", data: Data([1, 2]))
        let sheet = DraftAttachment(filename: "budget.csv", data: Data([1]))
        XCTAssertEqual(photo.summary.iconName, "photo")
        XCTAssertEqual(photo.summary.displayName, "photo-1.jpg")
        XCTAssertNotEqual(sheet.summary.iconName, "photo")
        XCTAssertEqual(photo.summary.id, photo.id)
    }

    func testMissingUploadsAreForgottenSoTheyUploadAgain() {
        var first = DraftAttachment(filename: "a.pdf", data: Data([1]))
        var second = DraftAttachment(filename: "b.pdf", data: Data([2]))
        first.uploadedId = "att-1"
        second.uploadedId = "att-2"
        let result = DraftAttachmentUpload.clearingUploads([first, second], missing: ["att-2"])
        XCTAssertEqual(result[0].uploadedId, "att-1")
        XCTAssertNil(result[1].uploadedId)
    }
}
