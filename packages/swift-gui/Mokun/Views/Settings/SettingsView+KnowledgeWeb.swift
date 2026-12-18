import SwiftUI

extension SettingsView {
    // MARK: - Web Search

    @ViewBuilder
    func webSearchSection(_ s: AppSettings) -> some View {
        settingsSection(String(localized: "Web search")) {
            settingsMenuRow(
                SettingsRowLabel.searchWith.title,
                detail: searchEngineDetail(searchEngineBinding(s).wrappedValue),
                selection: searchEngineBinding(s),
                options: [
                    (value: "builtin", label: String(localized: "Built-in multi-search")),
                    (value: "exa", label: String(localized: "Exa")),
                    (value: "duckduckgo", label: String(localized: "DuckDuckGo")),
                    (value: "brave", label: String(localized: "Brave Search")),
                    (value: "searxng", label: String(localized: "SearXNG"))
                ],
                icon: { value in
                    switch value {
                    case "builtin": return "sparkle.magnifyingglass"
                    case "exa": return "brain"
                    case "brave": return "shield.lefthalf.filled"
                    case "searxng": return "server.rack"
                    default: return "globe"
                    }
                }
            )
            switch searchEngineBinding(s).wrappedValue {
            case "exa":
                settingsTextFieldRow(
                    SettingsRowLabel.apiKey.title,
                    detail: String(localized: "Optional — a key raises the limits."),
                    text: binding(\.exaApiKey),
                    placeholder: String(localized: "Optional"),
                    isSecret: true
                )
            case "brave":
                settingsTextFieldRow(SettingsRowLabel.apiKey.title, text: binding(\.braveApiKey), placeholder: String(localized: "Brave Search API key"), isSecret: true)
            case "searxng":
                settingsTextFieldRow(SettingsRowLabel.serverURL.title, text: binding(\.searxngBaseUrl), placeholder: "https://searx.example.org")
            default:
                EmptyView()
            }
        }

        settingsSection(
            String(localized: "Reading pages"),
            subtitle: String(localized: "Some pages only show their content after running JavaScript. Mokun loads pages quickly first and opens them in a browser only when needed.")
        ) {
            settingsMenuRow(
                SettingsRowLabel.openPages.title,
                selection: binding(\.webFetchEngine),
                options: [
                    (value: "auto", label: String(localized: "Automatically (recommended)")),
                    (value: "donsetch-first", label: String(localized: "Always in the built-in browser")),
                    (value: "donsetch", label: String(localized: "Built-in browser when needed")),
                    (value: "crawl4ai", label: String(localized: "Crawl4AI when needed")),
                    (value: "static", label: String(localized: "Never run JavaScript"))
                ],
                icon: { value in
                    switch value {
                    case "donsetch", "donsetch-first": return "macwindow"
                    case "crawl4ai": return "tortoise"
                    case "static": return "doc.text"
                    default: return "wand.and.stars"
                    }
                }
            )
            SettingsRow(
                title: SettingsRowLabel.bundledBrowser.title,
                detail: String(localized: "To read web pages, Mokun uses its own bundled browser — not your Chrome. If macOS shows a notice about it, allow Mokun under Privacy & Security › App Management.")
            ) {
                Button("Open App Management settings") { AppManagementPermissionModel.shared.openSettings() }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        }

        settingsSection(String(localized: "Browser pane")) {
            SettingsToggleRow(
                title: SettingsRowLabel.developerMode.title,
                detail: String(localized: "Lets the agent read the browser pane's console and network log and run JavaScript in the page. JavaScript on other sites asks you first; on your own local pages and sites you always allowed, it runs directly."),
                isOn: binding(\.browserDeveloperMode)
            )
            settingsMenuRow(
                SettingsRowLabel.browserSearchEngine.title,
                detail: String(localized: "What the address bar searches with when you type something that is not an address."),
                selection: binding(\.browserSearchEngine),
                options: [
                    (value: "duckduckgo", label: String(localized: "DuckDuckGo")),
                    (value: "google", label: String(localized: "Google")),
                    (value: "bing", label: String(localized: "Bing")),
                    (value: "brave", label: String(localized: "Brave Search")),
                    (value: "ecosia", label: String(localized: "Ecosia")),
                    (value: "startpage", label: String(localized: "Startpage")),
                    (value: "qwant", label: String(localized: "Qwant")),
                    (value: "kagi", label: String(localized: "Kagi")),
                    (value: "yahoo", label: String(localized: "Yahoo")),
                    (value: "yandex", label: String(localized: "Yandex")),
                    (value: "baidu", label: String(localized: "Baidu")),
                    (value: "mojeek", label: String(localized: "Mojeek")),
                    (value: "custom", label: String(localized: "Custom URL"))
                ],
                icon: { value in value == "custom" ? "slider.horizontal.3" : "magnifyingglass" }
            )
            if s.browserSearchEngine == "custom" {
                settingsTextFieldRow(
                    String(localized: "Search URL"),
                    detail: String(localized: "Use \("%s") where the search terms go."),
                    text: binding(\.browserSearchEngineCustomUrl),
                    placeholder: "https://example.com/search?q=%s"
                )
            }
        }

        settingsSection(String(localized: "Maps")) {
            SettingsToggleRow(
                title: SettingsRowLabel.placesOnline.title,
                detail: String(localized: "Shows a map for places in answers. Place names are sent to OpenStreetMap (Windows, Linux) or Apple Maps (Mac)."),
                isOn: binding(\.mapLookupOnline)
            )
        }
    }

    /// What the picked engine does, under the "Search with" row.
    func searchEngineDetail(_ engine: String) -> String? {
        switch engine {
        case "builtin":
            return String(localized: "Asks several search engines at once on this Mac and ranks the results together. No account or key needed.")
        case "exa":
            return String(localized: "Exa finds pages by meaning rather than keywords. Works without a key.")
        case "brave", "searxng":
            return nil
        default:
            return String(localized: "Keyless. If it fails, Mokun falls back to another engine automatically.")
        }
    }

    /// One choice over three stored fields (see `SearchEngineChoice`).
    func searchEngineBinding(_ s: AppSettings) -> Binding<String> {
        Binding(
            get: { SearchEngineChoice.current(s) },
            set: { choice in
                updateSettings { current in SearchEngineChoice.apply(choice, to: &current) }
            }
        )
    }
}

/// The "Search with" menu is one choice over `donsetchSearch`, `exaEnabled` and `searchBackend`: built-in search runs first when on, then Exa when enabled, otherwise the chosen backend.
enum SearchEngineChoice {
    static let backends: Set<String> = ["duckduckgo", "brave", "searxng"]

    static func current(_ settings: AppSettings) -> String {
        if settings.donsetchSearch { return "builtin" }
        if settings.exaEnabled { return "exa" }
        return settings.searchBackend
    }

    static func apply(_ choice: String, to settings: inout AppSettings) {
        settings.donsetchSearch = choice == "builtin"
        settings.exaEnabled = choice == "exa"
        if backends.contains(choice) { settings.searchBackend = choice }
    }
}
