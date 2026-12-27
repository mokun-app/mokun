import Foundation

extension KeyedDecodingContainer {
    /// A field that is absent or has another shape reads as nil instead of failing what carries it.
    func lenient<Value: Decodable>(_ type: Value.Type, _ key: Key) -> Value? {
        try? decodeIfPresent(type, forKey: key)
    }
}

/// A list element that reads as nil when its shape is wrong, so it drops itself and not the list.
struct LossyElement<Value: Decodable>: Decodable {
    let value: Value?

    init(from decoder: any Decoder) throws {
        value = try? Value(from: decoder)
    }
}
