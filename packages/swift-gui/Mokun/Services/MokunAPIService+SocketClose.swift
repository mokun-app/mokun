// Services/MokunAPIService+SocketClose.swift
// The app's sockets to one runtime, closed for a runtime the app is about to let go.

import Foundation

extension MokunAPIService {
    /// Cancels the socket and keeps it until it reports closed, so a release can wait for it.
    func retireSocket() {
        guard let socket = webSocketTask else { return }
        socket.cancel(with: .goingAway, reason: nil)
        retiringSockets.removeAll { $0.state == .completed }
        retiringSockets.append(socket)
        webSocketTask = nil
    }

    /// Disconnects if the client is on the runtime at `port`; returns every socket to it that may
    /// still be closing.
    func closeSockets(port: Int) -> [any RuntimeClientSocket] {
        if configuredPort == port { disconnect() }
        return retiringSockets.filter { $0.originalRequest?.url?.port == port }
    }
}
