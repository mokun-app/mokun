import Darwin
import Foundation

/// Disk-change stream for live HTML. vnode events first; mtime poll if the fd cannot open.
/// An atomic replace (rename / delete of the watched inode) re-arms on the new file.
@MainActor
final class ArtifactFileWatcher {
    func events(for path: String) -> AsyncStream<Void> {
        AsyncStream { continuation in
            let watch = ArtifactFileWatch(path: path, continuation: continuation)
            continuation.onTermination = { _ in Task { @MainActor in watch.stop() } }
            watch.arm()
        }
    }

    nonisolated static func modificationDate(at path: String) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: path)[.modificationDate] as? Date)
    }
}

@MainActor
private final class ArtifactFileWatch {
    private let path: String
    private let continuation: AsyncStream<Void>.Continuation
    private var source: DispatchSourceFileSystemObject?
    private var poll: Task<Void, Never>?
    private var stopped = false

    init(path: String, continuation: AsyncStream<Void>.Continuation) {
        self.path = path
        self.continuation = continuation
    }

    func arm() {
        guard !stopped else { return }
        let fileDescriptor = Darwin.open(path, O_EVTONLY)
        guard fileDescriptor >= 0 else {
            startPolling()
            return
        }
        let source = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fileDescriptor,
            eventMask: [.write, .extend, .rename, .delete, .link, .attrib],
            queue: .main
        )
        source.setEventHandler { [weak self, weak source] in
            guard let self, let source else { return }
            self.continuation.yield()
            if !source.data.isDisjoint(with: [.rename, .delete]) { self.rearm() }
        }
        source.setCancelHandler { Darwin.close(fileDescriptor) }
        self.source = source
        source.resume()
    }

    /// The fd follows the old inode; look the path up again once the replacement lands.
    private func rearm() {
        source?.cancel()
        source = nil
        poll = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
            self?.arm()
        }
    }

    /// The stat runs off the main actor.
    private func startPolling() {
        let path = path
        let continuation = continuation
        poll = Task.detached {
            var last = ArtifactFileWatcher.modificationDate(at: path)
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(800))
                let next = ArtifactFileWatcher.modificationDate(at: path)
                if next != last {
                    last = next
                    continuation.yield()
                }
            }
            continuation.finish()
        }
    }

    func stop() {
        stopped = true
        source?.cancel()
        source = nil
        poll?.cancel()
    }
}
