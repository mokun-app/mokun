import Foundation
import Observation
import ServiceManagement

enum LoginItemStatus: Equatable {
    case off
    case enabled
    /// Registered, but the user must allow it in System Settings → Login Items.
    case requiresApproval
}

/// The system's login item API for the app itself, behind a seam for tests.
@MainActor
protocol LoginItemService: AnyObject {
    var status: LoginItemStatus { get }
    func register() throws
    func unregister() throws
    func openSystemSettings()
}

@MainActor
final class SystemLoginItemService: LoginItemService {
    var status: LoginItemStatus {
        switch SMAppService.mainApp.status {
        case .enabled: return .enabled
        case .requiresApproval: return .requiresApproval
        default: return .off
        }
    }

    func register() throws { try SMAppService.mainApp.register() }
    func unregister() throws { try SMAppService.mainApp.unregister() }
    func openSystemSettings() { SMAppService.openSystemSettingsLoginItems() }
}

/// "Open Mokun at login": off until the user turns it on. The state is the
/// system's, read back after every change, never kept in a setting of ours.
@MainActor
@Observable
final class LoginItemModel {
    private let service: LoginItemService
    private(set) var status: LoginItemStatus
    private(set) var error: String?

    init(service: LoginItemService = SystemLoginItemService()) {
        self.service = service
        status = service.status
    }

    var isOn: Bool { status != .off }

    func refresh() {
        status = service.status
    }

    func setEnabled(_ enabled: Bool) {
        error = nil
        do {
            if enabled { try service.register() } else { try service.unregister() }
        } catch {
            self.error = error.localizedDescription
        }
        status = service.status
    }

    func openSystemSettings() {
        service.openSystemSettings()
    }
}
