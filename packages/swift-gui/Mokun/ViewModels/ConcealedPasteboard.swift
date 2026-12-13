import AppKit

/// Copies a credential-like string (a one-time sign-in or pairing link): the concealed and transient types keep
/// clipboard managers from recording it.
enum ConcealedPasteboard {
    static func copy(_ text: String, to pasteboard: NSPasteboard = .general) {
        let concealed = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
        let transient = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
        pasteboard.clearContents()
        pasteboard.declareTypes([.string, concealed, transient], owner: nil)
        pasteboard.setString(text, forType: .string)
        pasteboard.setData(Data(), forType: concealed)
        pasteboard.setData(Data(), forType: transient)
    }
}
