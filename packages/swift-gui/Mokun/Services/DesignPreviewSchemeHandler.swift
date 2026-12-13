import MokunGUIKit
import Foundation

// Where the native Design preview (`DesignPreviewWebView`) reaches the runtime; the `mokun-design:`
// transport itself is MokunGUIKit's `DesignPreviewSchemeHandler`, shared with the phone.

extension MokunAPIService {
    /// Where the native page views load from; nil while no runtime is connected.
    var pageViewEndpoint: DesignPreviewEndpoint? {
        baseURL.isEmpty ? nil : DesignPreviewEndpoint(baseURL: baseURL, token: authToken)
    }
}
