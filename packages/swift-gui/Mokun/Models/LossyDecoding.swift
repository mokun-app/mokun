import Foundation

/// One array element that decodes or is skipped. Decoding it never throws, so
/// the surrounding array keeps reading past a row that does not fit.
struct Lossy<Element: Decodable>: Decodable {
    let value: Element?
    init(from decoder: Decoder) throws { value = try? Element(from: decoder) }
}

/// A list payload where one bad row must not hide the others: elements that do
/// not decode are dropped and counted.
struct LossyArray<Element: Decodable>: Decodable {
    let elements: [Element]
    let skipped: Int

    init(from decoder: Decoder) throws {
        var container = try decoder.unkeyedContainer()
        var kept: [Element] = []
        var dropped = 0
        while !container.isAtEnd {
            if let element = try container.decode(Lossy<Element>.self).value {
                kept.append(element)
            } else {
                dropped += 1
            }
        }
        elements = kept
        skipped = dropped
    }
}

extension KeyedDecodingContainer {
    /// The array under `key`, row by row; absent, null or not an array reads as empty.
    func decodeLossy<Element: Decodable>(_ type: Element.Type, forKey key: Key) -> [Element] {
        ((try? decodeIfPresent(LossyArray<Element>.self, forKey: key)) ?? nil)?.elements ?? []
    }
}
