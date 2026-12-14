import Foundation

/// The runtime's diagnostics bundle (`GET /api/diagnostics/export`): an allowlisted zip of
/// technical facts, built by the runtime and saved where the user chooses.
extension MokunAPIService {
    func fetchDiagnosticsBundle() async throws -> (fileName: String, data: Data) {
        guard !baseURL.isEmpty, let url = URL(string: "\(baseURL)/api/diagnostics/export") else {
            throw APIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        request.timeoutInterval = 60
        let (data, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse, let failure = APIError.fromHTTP(status: http.statusCode, body: data) {
            throw failure
        }
        let disposition = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        let name = disposition.components(separatedBy: "filename=\"").dropFirst().first?
            .components(separatedBy: "\"").first ?? ""
        let safe = name.hasPrefix("mokun-diagnostics-") && name.hasSuffix(".zip") && !name.contains("/")
        return (safe ? name : "mokun-diagnostics.zip", data)
    }
}
