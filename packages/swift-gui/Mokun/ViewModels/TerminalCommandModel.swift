// ViewModels/TerminalCommandModel.swift
// The `mokun` command in every terminal: a link in /usr/local/bin to the start script inside the app.
// The folder belongs to macOS, so adding or removing the link asks for the Mac's password once; the
// link survives updates because it points into the app.

import Foundation
import Observation

enum TerminalCommandStatus: Equatable {
    /// Nothing there, or the link of a Mokun that sits somewhere else.
    case off
    case on
    /// Another program's command has the name; it is left alone.
    case taken
    /// This copy cannot be linked to: a disk image, a translocated copy or a build folder goes away.
    case unavailable
}

enum TerminalCommandFailure: Error, Equatable {
    case cancelled
    case failed(String)
}

/// The link on disk, behind a seam for tests.
@MainActor
protocol TerminalCommandService: AnyObject {
    var status: TerminalCommandStatus { get }
    func link() throws(TerminalCommandFailure)
    func unlink() throws(TerminalCommandFailure)
}

/// Where the command goes and what may be done to what is there. No side effects.
struct TerminalCommandLink: Equatable {
    static let launcherInApp = ".app/Contents/Resources/Resources/mokun"

    var command = "/usr/local/bin/mokun"
    /// The start script of this copy of the app, nil where the copy will not stay.
    let launcher: String?

    static func launcher(resources: String?, isExecutable: (String) -> Bool) -> String? {
        guard let resources else { return nil }
        let path = resources + "/Resources/mokun"
        let passing = path.hasPrefix("/Volumes/") || path.contains("/AppTranslocation/") || path.contains("/DerivedData/")
        return !passing && path.hasSuffix(launcherInApp) && isExecutable(path) ? path : nil
    }

    /// `target` is where the link at `command` points, nil when it is no link.
    func status(target: String?, exists: Bool) -> TerminalCommandStatus {
        if let target {
            if target == launcher { return .on }
            if !target.hasSuffix(Self.launcherInApp) { return .taken }
        } else if exists {
            return .taken
        }
        return launcher == nil ? .unavailable : .off
    }

    /// Only ever replaces a link: a file that arrived since the last look stays.
    var linkScript: String? {
        guard let launcher else { return nil }
        let command = Self.quoted(command)
        let folder = Self.quoted((self.command as NSString).deletingLastPathComponent)
        return "/bin/mkdir -p \(folder) && { [ ! -e \(command) ] || [ -L \(command) ]; } && /bin/ln -sfn \(Self.quoted(launcher)) \(command)"
    }

    var unlinkScript: String {
        let command = Self.quoted(command)
        return "[ -L \(command) ] && /bin/rm -f \(command)"
    }

    static func quoted(_ path: String) -> String {
        "'" + path.replacingOccurrences(of: "'", with: #"'\''"#) + "'"
    }

    static func appleScript(shell: String, prompt: String) -> String {
        let literal = { (text: String) in
            "\"" + text.replacingOccurrences(of: #"\"#, with: #"\\"#).replacingOccurrences(of: "\"", with: #"\""#) + "\""
        }
        return "do shell script \(literal(shell)) with prompt \(literal(prompt)) with administrator privileges"
    }
}

@MainActor
final class SystemTerminalCommandService: TerminalCommandService {
    private let place: TerminalCommandLink

    init(place: TerminalCommandLink? = nil) {
        self.place = place ?? TerminalCommandLink(
            launcher: TerminalCommandLink.launcher(
                resources: Bundle.main.resourceURL?.path,
                isExecutable: { FileManager.default.isExecutableFile(atPath: $0) }
            )
        )
    }

    var status: TerminalCommandStatus {
        let files = FileManager.default
        return place.status(
            target: try? files.destinationOfSymbolicLink(atPath: place.command),
            exists: files.fileExists(atPath: place.command)
        )
    }

    func link() throws(TerminalCommandFailure) {
        guard let script = place.linkScript else { return }
        try run(script, prompt: String(
            localized: "Mokun adds a link in /usr/local/bin so that every terminal finds the “mokun” command.",
            comment: "Shown in the macOS password dialog"
        ))
    }

    func unlink() throws(TerminalCommandFailure) {
        try run(place.unlinkScript, prompt: String(
            localized: "Mokun removes the “mokun” command from /usr/local/bin.",
            comment: "Shown in the macOS password dialog"
        ))
    }

    /// In this process, so that the dialog names Mokun; AppleScript runs on the main thread only, which
    /// waits until the dialog is answered. macOS checks the password and hands Mokun the outcome alone.
    private func run(_ shell: String, prompt: String) throws(TerminalCommandFailure) {
        var details: NSDictionary?
        let script = NSAppleScript(source: TerminalCommandLink.appleScript(shell: shell, prompt: prompt))
        _ = script?.executeAndReturnError(&details)
        guard let details else { return }
        if details[NSAppleScript.errorNumber] as? Int == userCanceledErr { throw .cancelled }
        throw .failed(details[NSAppleScript.errorMessage] as? String ?? "")
    }
}

/// What the onboarding step and the Settings switch show. The state is the disk's, read back after every change.
@MainActor
@Observable
final class TerminalCommandModel {
    private let service: TerminalCommandService
    private(set) var status: TerminalCommandStatus
    private(set) var failure: TerminalCommandFailure?

    init(service: TerminalCommandService = SystemTerminalCommandService()) {
        self.service = service
        status = service.status
    }

    func refresh() { status = service.status }

    func setEnabled(_ enabled: Bool) {
        failure = nil
        do throws(TerminalCommandFailure) {
            if enabled { try service.link() } else { try service.unlink() }
        } catch {
            failure = error
        }
        refresh()
    }

    /// Why the command is not there, or what became of the last try; nil where the switch says enough.
    var note: String? {
        switch (status, failure) {
        case (.taken, _):
            String(localized: "Another program already uses this name", comment: "The mokun terminal command cannot be set up")
        case (.unavailable, _):
            String(localized: "Move Mokun to the Applications folder first", comment: "The mokun terminal command cannot be set up")
        case (_, .cancelled):
            String(localized: "Cancelled, nothing changed", comment: "The password dialog for the mokun terminal command was cancelled")
        case (_, .failed(let message)):
            message.isEmpty ? String(localized: "Something went wrong") : message
        case (_, nil):
            nil
        }
    }
}
