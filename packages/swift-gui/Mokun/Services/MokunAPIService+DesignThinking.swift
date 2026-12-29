import Foundation

extension MokunAPIService {
    /// The level new designs on this model start with; no chat is touched.
    func setDesignThinkingMode(_ mode: String, provider: String, model: String) async throws -> Bool {
        try await performAction(
            method: "setChatThinkingMode", params: ["mode": mode, "designModel": model, "provider": provider]
        )
    }
}
