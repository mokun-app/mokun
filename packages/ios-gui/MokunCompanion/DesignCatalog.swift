import Observation
import UIKit

/// The pages of each design the Designs page lists, read from the Mac when a row or a design first needs them and
/// again when the page is pulled down.
@MainActor
@Observable
final class DesignCatalog {
    private(set) var units: [String: [DesignUnit]] = [:]
    /// Designs whose last read got no answer.
    private(set) var unreachable: Set<String> = []
    @ObservationIgnored private var loading: Set<String> = []
    @ObservationIgnored private let pictures = NSCache<NSString, UIImage>()

    func pages(of design: DesignSummary) -> [DesignPageRef] {
        DesignListing.pages(of: units[design.id] ?? [])
    }

    /// Reads the design's pages; `force` reads again even when they are known.
    func load(_ design: DesignSummary, using api: CompanionAPI, force: Bool = false) async {
        guard force || units[design.id] == nil, loading.insert(design.id).inserted else { return }
        defer { loading.remove(design.id) }
        if let found = await api.listDesignUnits(chatId: design.readingChatId) {
            units[design.id] = found
            unreachable.remove(design.id)
        } else {
            unreachable.insert(design.id)
        }
    }

    /// The page's picture: kept while the page does not change, asked of the Mac otherwise.
    func picture(of page: DesignPageRef, using api: CompanionAPI) async -> UIImage? {
        let key = page.pictureKey as NSString
        if let kept = pictures.object(forKey: key) { return kept }
        guard let image = await api.designThumbnail(sessionId: page.sessionId, ref: page.page.ref) else { return nil }
        pictures.setObject(image, forKey: key)
        return image
    }
}
