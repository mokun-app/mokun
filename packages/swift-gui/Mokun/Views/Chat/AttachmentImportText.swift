import Foundation

extension AttachmentImport {
    /// A text Mokun hands to the composer, as a file under `label`.
    init(text: String, label: String) {
        do {
            let file = try ChatAttachmentSupport.writePastedData(Data(text.utf8), fileExtension: "txt")
            self.init(candidates: [.file(file, label: label, ownedTemporaryFile: file)])
        } catch {
            self.init(errors: [String(localized: "Could not attach “\(label)”: \(error.localizedDescription)")])
        }
    }
}
