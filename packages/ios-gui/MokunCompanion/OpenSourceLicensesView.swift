import SwiftUI

/// What ships inside the iPhone app and needs a notice: the Companion's own
/// Apache-2.0 licence, the bundled `mermaid.min.js` and KaTeX (MIT), two Phosphor glyphs (MIT) and the on-device voice
/// engine (sherpa-onnx, Apache-2.0, with ONNX Runtime, MIT). The Companion links no other package; the full
/// per-package list of the Mokun project is the repository's `THIRD_PARTY_NOTICES`.
struct OpenSourceLicensesView: View {
    /// The Mermaid licence text staged by `scripts/bundle-web-preview-assets.sh`;
    /// nil in a build that did not run it.
    private static let mermaidLicense: String? = Bundle.main
        .url(forResource: "mermaid-LICENSE", withExtension: "txt")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    private static let katexLicense: String? = Bundle.main
        .url(forResource: "katex-LICENSE", withExtension: "txt")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    private static let phosphorNotice = """
        Copyright (c) 2020 Phosphor Icons

        Permission is hereby granted, free of charge, to any person obtaining a copy of this software and \
        associated documentation files (the "Software"), to deal in the Software without restriction, including \
        without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell \
        copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the \
        following conditions:

        The above copyright notice and this permission notice shall be included in all copies or substantial \
        portions of the Software.

        THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT \
        LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN \
        NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, \
        WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE \
        SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
        """

    private static let repositoryNotices = URL(string: "https://github.com/mokun-app/mokun/blob/main/THIRD_PARTY_NOTICES")

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: CompanionSpace.s20) {
                block(
                    title: String(localized: "Mokun Companion"),
                    detail: String(localized: "Apache-2.0")
                ) {
                    Text("Mokun Companion is licensed under the Apache License 2.0.")
                }
                block(title: String(localized: "Mermaid 12.2.0"), detail: "MIT") {
                    Text("Draws diagrams offline. The bundled file includes its own open-source dependencies.")
                    if let text = Self.mermaidLicense {
                        Text(text)
                            .companionFont(CompanionTheme.mono(CompanionType.sectionLabel))
                            .textSelection(.enabled)
                    } else {
                        Text("The license text is not included in this build.")
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                block(title: String(localized: "KaTeX 0.19.1"), detail: "MIT") {
                    Text("Typesets math offline, with its fonts.")
                    if let text = Self.katexLicense {
                        Text(text)
                            .companionFont(CompanionTheme.mono(CompanionType.sectionLabel))
                            .textSelection(.enabled)
                    } else {
                        Text("The license text is not included in this build.")
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                block(title: String(localized: "Phosphor Icons"), detail: "MIT") {
                    Text("Draws the incognito and sub-agent icons.")
                    Text(Self.phosphorNotice)
                        .companionFont(CompanionTheme.mono(CompanionType.sectionLabel))
                        .textSelection(.enabled)
                }
                block(title: String(localized: "sherpa-onnx 2.0.4"), detail: String(localized: "Apache-2.0")) {
                    Text("Speaks the voice on this iPhone.")
                }
                block(title: String(localized: "ONNX Runtime 1.28.2"), detail: "MIT") {
                    Text("Runs the speech models.")
                }
                if let url = Self.repositoryNotices {
                    Link(destination: url) {
                        Label("Full list of third-party licenses", systemImage: "arrow.up.right.square")
                    }
                    .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
                }
            }
            .padding(CompanionSpace.s16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .companionBackground()
        .navigationTitle("Open-Source Licenses")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func block<Content: View>(
        title: String,
        detail: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            HStack(alignment: .firstTextBaseline) {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                Text(detail)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            content()
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkSecondary)
        }
    }
}
