import SwiftUI

extension SettingsView {
    // MARK: - Reliability helpers (used from Advanced)

    func harnessCounterRow(_ label: String, _ value: Int) -> some View {
        harnessCounterRow(label, "\(value)")
    }

    /// A read-only counter: label left, tabular value right.
    func harnessCounterRow(_ label: String, _ value: String) -> some View {
        SettingsRow(title: label) {
            Text(value)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .monospacedDigit()
        }
    }
}
