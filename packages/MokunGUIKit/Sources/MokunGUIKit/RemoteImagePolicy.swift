import Foundation

/// Where a markdown image address came from.
public enum ImageOrigin: Sendable {
    /// Assistant or tool text: the address can carry data (a secret in the
    /// query) that a fetch on render would send out without a click.
    case modelText
    /// Content the person wrote or chose.
    case person
}

public enum RemoteImagePolicy {
    /// Whether an image address may be fetched without the person asking.
    /// Remote addresses load on a click only; local files carry no network.
    public static func autoLoad(_ raw: String, origin: ImageOrigin) -> Bool {
        guard isRemote(raw) else { return true }
        return origin == .person
    }

    public static func isRemote(_ raw: String) -> Bool {
        guard let scheme = URL(string: raw)?.scheme?.lowercased() else { return false }
        return scheme == "http" || scheme == "https"
    }

    /// The host shown on the placeholder, without credentials, path or query.
    public static func hostLabel(_ raw: String) -> String {
        URL(string: raw)?.host(percentEncoded: false) ?? ""
    }
}

/// How the app-wide `OpenURLAction` handles an address a view did not route itself.
public enum AppOpenURLRoute: Equatable, Sendable {
    case revealFile
    case agentLink
    case system
    case refuse

    public static func decide(_ url: URL, externalSchemes: Set<String>) -> AppOpenURLRoute {
        guard let scheme = url.scheme?.lowercased() else { return .refuse }
        if scheme == "file" { return .revealFile }
        if scheme == "mokun" { return .agentLink }
        return externalSchemes.contains(scheme) ? .system : .refuse
    }
}
