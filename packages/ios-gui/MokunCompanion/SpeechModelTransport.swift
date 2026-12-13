import Foundation

/// How the phone gets the speech model files from its Mac. A protocol so the install logic runs
/// against a fake in tests.
protocol SpeechModelTransport: Sendable {
    func manifest() async throws -> SpeechModelManifest
    /// Writes the bytes of `file` from byte `offset` on into `destination` (appending when `offset` > 0),
    /// calling `progress` with the bytes the file has on disk. A server that ignores the range restarts it.
    func download(
        _ file: SpeechModelFile, of engine: SpeechEngine, into destination: URL, resumingAt offset: Int64,
        progress: @Sendable (Int64) -> Void
    ) async throws
}

enum SpeechModelTransportError: Error, Equatable {
    case status(Int)
    case malformedManifest
    case shortFile(expected: Int64, got: Int64)
}

/// The Companion's authenticated, pinned HTTP route to the Mac's model files.
struct CompanionSpeechTransport: SpeechModelTransport {
    let baseURL: URL
    let token: String
    let fingerprint: String?

    func manifest() async throws -> SpeechModelManifest {
        var data = Data()
        for try await part in PinnedByteStream.open(request(path: "api/speech/models"), pinnedTo: fingerprint) {
            switch part {
            case .response(let status):
                guard status == 200 else { throw SpeechModelTransportError.status(status) }
            case .data(let bytes):
                data.append(bytes)
            }
        }
        guard let manifest = try? JSONDecoder().decode(SpeechModelManifest.self, from: data) else {
            throw SpeechModelTransportError.malformedManifest
        }
        return manifest
    }

    func download(
        _ file: SpeechModelFile, of engine: SpeechEngine, into destination: URL, resumingAt offset: Int64,
        progress: @Sendable (Int64) -> Void
    ) async throws {
        guard let route = SpeechModelPath.routePath(engine: engine, name: file.name) else {
            throw SpeechModelPlan.Failure.unsafeFileName(file.name)
        }
        var request = request(path: "api/speech/models/" + route)
        if offset > 0 { request.setValue("bytes=\(offset)-", forHTTPHeaderField: "Range") }
        var handle: FileHandle?
        defer { try? handle?.close() }
        var written = offset
        for try await part in PinnedByteStream.open(request, pinnedTo: fingerprint) {
            switch part {
            case .response(let status):
                guard status == 206 || (status == 200) else { throw SpeechModelTransportError.status(status) }
                // A server that ignored the range sends the whole file: start over.
                if status == 200 { written = 0 }
                handle = try Self.openForWriting(destination, at: written)
            case .data(let bytes):
                try handle?.write(contentsOf: bytes)
                written += Int64(bytes.count)
                progress(written)
            }
        }
        guard written == file.size else { throw SpeechModelTransportError.shortFile(expected: file.size, got: written) }
    }

    /// `path` is already percent-encoded per component, so it joins the origin as text.
    private func request(path: String) -> URLRequest {
        let origin = baseURL.absoluteString.hasSuffix("/") ? String(baseURL.absoluteString.dropLast()) : baseURL.absoluteString
        var request = URLRequest(url: URL(string: "\(origin)/\(path)") ?? baseURL)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        return request
    }

    private static func openForWriting(_ url: URL, at offset: Int64) throws -> FileHandle {
        if !FileManager.default.fileExists(atPath: url.path) {
            FileManager.default.createFile(atPath: url.path, contents: nil)
        }
        let handle = try FileHandle(forWritingTo: url)
        try handle.truncate(atOffset: UInt64(offset))
        try handle.seek(toOffset: UInt64(offset))
        return handle
    }
}
