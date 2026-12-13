import Foundation
import ObjectiveC
import XCTest

/// Base class for tests that assert the English catalog strings. The kit's
/// `Bundle.module` lookups follow the machine's language, which Foundation
/// caches before any test runs, so each subclass swaps the preferred-language
/// resolution for English while it runs and restores it afterwards.
class EnglishUITestCase: XCTestCase {
    private static let selector = NSSelectorFromString("preferredLocalizationsFromArray:forPreferences:")
    nonisolated(unsafe) private static var original: IMP?

    override class func setUp() {
        super.setUp()
        guard let method = class_getClassMethod(Bundle.self, selector) else { return }
        let english: @convention(block) (AnyObject, [String], [String]?) -> [String] = { _, available, _ in
            available.contains("en") ? ["en"] : Array(available.prefix(1))
        }
        original = method_setImplementation(method, imp_implementationWithBlock(english))
    }

    override class func tearDown() {
        if let original, let method = class_getClassMethod(Bundle.self, selector) {
            method_setImplementation(method, original)
        }
        original = nil
        super.tearDown()
    }
}
