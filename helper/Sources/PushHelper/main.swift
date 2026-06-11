// PushHelper — streams raw trackpad multitouch data (per-finger position +
// pressure) to the abelton-push web emulator over a localhost WebSocket.
//
// Uses OpenMultitouchSupport (wrapper around the private
// MultitouchSupport.framework), so this binary must NOT be sandboxed
// (plain `swift run` executables are not).
//
// Protocol: JSON text frames on ws://127.0.0.1:9333
//   {"t":<unix-seconds>,"touches":[{"id":0,"x":0.42,"y":0.61,"p":1.32,"d":0.8,"s":"touching"}]}
//   x/y are normalised 0..1 (origin bottom-left), p = raw pressure, d = density.

import Foundation
import Network
import OpenMultitouchSupport

// MARK: - Localhost WebSocket broadcast server

final class WSServer: @unchecked Sendable {
    private let queue = DispatchQueue(label: "push-helper.ws")
    private var connections: [NWConnection] = []
    private var listener: NWListener?
    let port: UInt16

    init(port: UInt16) {
        self.port = port
    }

    func start() throws {
        let params = NWParameters.tcp
        let wsOptions = NWProtocolWebSocket.Options()
        wsOptions.autoReplyPing = true
        params.defaultProtocolStack.applicationProtocols.insert(wsOptions, at: 0)
        // Loopback only — never expose trackpad data on the network.
        params.requiredLocalEndpoint = .hostPort(
            host: .ipv4(.loopback),
            port: NWEndpoint.Port(rawValue: port)!
        )
        let listener = try NWListener(using: params)
        self.listener = listener
        listener.newConnectionHandler = { [weak self] conn in
            guard let self else { return }
            self.queue.async {
                self.connections.append(conn)
                NSLog("PushHelper: client connected (%d total)", self.connections.count)
            }
            conn.stateUpdateHandler = { [weak self, weak conn] state in
                switch state {
                case .failed, .cancelled: self?.remove(conn)
                default: break
                }
            }
            conn.start(queue: self.queue)
            self.receiveLoop(conn)
        }
        listener.start(queue: queue)
        NSLog("PushHelper: listening on ws://127.0.0.1:%d", Int(port))
    }

    private func remove(_ conn: NWConnection?) {
        guard let conn else { return }
        queue.async { self.connections.removeAll { $0 === conn } }
    }

    /// Keep reading (and discarding) client messages so close frames are processed.
    private func receiveLoop(_ conn: NWConnection) {
        conn.receiveMessage { [weak self, weak conn] _, _, _, error in
            guard let self, let conn else { return }
            if error != nil {
                self.remove(conn)
                conn.cancel()
                return
            }
            self.receiveLoop(conn)
        }
    }

    func broadcast(_ text: String) {
        guard let data = text.data(using: .utf8) else { return }
        queue.async {
            guard !self.connections.isEmpty else { return }
            let meta = NWProtocolWebSocket.Metadata(opcode: .text)
            let ctx = NWConnection.ContentContext(identifier: "frame", metadata: [meta])
            for c in self.connections where c.state == .ready {
                c.send(content: data, contentContext: ctx, isComplete: true, completion: .idempotent)
            }
        }
    }
}

// MARK: - Main

let port: UInt16 = 9333
let server = WSServer(port: port)
do {
    try server.start()
} catch {
    NSLog("PushHelper: failed to start WebSocket server: %@", String(describing: error))
    exit(1)
}

let manager = OMSManager.shared

/// States that represent a finger actually on the surface.
let activeStates: Set<OMSState> = [.starting, .making, .touching]

let streamTask = Task {
    var lastWasEmpty = true
    for await touches in manager.touchDataStream {
        let active = touches.filter { activeStates.contains($0.state) }
        // Skip redundant empty frames, but always send the *first* empty one
        // so the client knows all fingers lifted.
        if active.isEmpty && lastWasEmpty { continue }
        lastWasEmpty = active.isEmpty

        var parts: [String] = []
        parts.reserveCapacity(active.count)
        for t in active {
            parts.append(
                "{\"id\":\(t.id),\"x\":\(t.position.x),\"y\":\(t.position.y)," +
                "\"p\":\(t.pressure),\"d\":\(t.density),\"s\":\"\(t.state.rawValue)\"}"
            )
        }
        let json = "{\"t\":\(Date().timeIntervalSince1970),\"touches\":[\(parts.joined(separator: ","))]}"
        server.broadcast(json)
    }
}

_ = manager.startListening()
NSLog("PushHelper: multitouch listener started")

// Clean shutdown on Ctrl-C / SIGTERM (sent by the Vite dev server on exit).
signal(SIGINT, SIG_IGN)
signal(SIGTERM, SIG_IGN)
let sigint = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
let sigterm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
let shutdown: @Sendable () -> Void = {
    _ = manager.stopListening()
    streamTask.cancel()
    exit(0)
}
sigint.setEventHandler(handler: shutdown)
sigterm.setEventHandler(handler: shutdown)
sigint.resume()
sigterm.resume()

RunLoop.main.run()
