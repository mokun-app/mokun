import XCTest
@testable import Mokun

final class StrippedMarkupCacheTests: XCTestCase {
    /// A rebuild strips every loaded message; the second pass over the same
    /// 2,000 texts must come from the cache, not the ~22 regex passes.
    func testSecondPassOverTwoThousandMarkupTextsIsServedFromCache() {
        let texts = (0..<2_000).map { index in
            "Case \(index): use List<Item\(index)> here <tool_call>noise \(index)</tool_call> and keep going."
        }
        for text in texts { _ = stripXmlToolMarkup(text) }
        let before = strippedMarkupMisses.withLock { $0 }
        for text in texts { _ = stripXmlToolMarkup(text) }
        let after = strippedMarkupMisses.withLock { $0 }
        XCTAssertEqual(after - before, 0)
    }
}
