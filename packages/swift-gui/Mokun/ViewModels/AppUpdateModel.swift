// ViewModels/AppUpdateModel.swift
// App updates through Sparkle: the menu item and the Settings switch talk to
// this model, Sparkle owns the feed, the signature check and the install UI.

import Foundation
import Observation
import Sparkle

/// What the model needs from an updater; `SparkleUpdateDriver` is the real one.
@MainActor
protocol AppUpdateDriving: AnyObject {
    var canCheckForUpdates: Bool { get }
    var automaticallyChecksForUpdates: Bool { get set }
    func checkForUpdates()
    /// Called whenever `canCheckForUpdates` flips.
    func onCanCheckChange(_ handler: @escaping @MainActor () -> Void)
}

@MainActor
final class SparkleUpdateDriver: NSObject, AppUpdateDriving {
    private let controller: SPUStandardUpdaterController
    private var observation: NSKeyValueObservation?

    /// `startingUpdater: false` keeps an inert boot (tests, MOKUN_INERT) off the network.
    init(startingUpdater: Bool) {
        controller = SPUStandardUpdaterController(startingUpdater: startingUpdater, updaterDelegate: nil, userDriverDelegate: nil)
        super.init()
    }

    var canCheckForUpdates: Bool { controller.updater.canCheckForUpdates }

    var automaticallyChecksForUpdates: Bool {
        get { controller.updater.automaticallyChecksForUpdates }
        set { controller.updater.automaticallyChecksForUpdates = newValue }
    }

    func checkForUpdates() { controller.checkForUpdates(nil) }

    func onCanCheckChange(_ handler: @escaping @MainActor () -> Void) {
        observation = controller.updater.observe(\.canCheckForUpdates) { _, _ in
            Task { @MainActor in handler() }
        }
    }
}

@MainActor
@Observable
final class AppUpdateModel {
    private let driver: AppUpdateDriving
    private(set) var canCheck: Bool
    private(set) var automaticChecks: Bool

    init(driver: AppUpdateDriving = SparkleUpdateDriver(startingUpdater: !MokunRuntimeEnvironment.isInert)) {
        self.driver = driver
        canCheck = driver.canCheckForUpdates
        automaticChecks = driver.automaticallyChecksForUpdates
        driver.onCanCheckChange { [weak self] in
            guard let self else { return }
            canCheck = self.driver.canCheckForUpdates
        }
    }

    func checkForUpdates() { driver.checkForUpdates() }

    func setAutomaticChecks(_ enabled: Bool) {
        driver.automaticallyChecksForUpdates = enabled
        automaticChecks = driver.automaticallyChecksForUpdates
    }
}
