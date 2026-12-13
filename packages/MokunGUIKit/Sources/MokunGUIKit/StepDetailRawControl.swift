import Foundation

/// The raw-output control of an opened tool row (`contracts/step-detail.json`): the output sits
/// behind it iff the detail has a list or the output carries its own label.
public enum StepDetailRawControl {
    /// The control's label when the output sits behind it; nil when there is no output or it is shown directly.
    public static func label(
        hasOutput: Bool,
        hasList: Bool,
        outputRawLabel: String?,
        listRawLabel: String?
    ) -> String? {
        guard hasOutput, hasList || outputRawLabel != nil else { return nil }
        return outputRawLabel ?? listRawLabel
    }
}
