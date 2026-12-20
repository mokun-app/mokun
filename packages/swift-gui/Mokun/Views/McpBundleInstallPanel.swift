// McpBundleInstallPanel.swift
// Install card for a `.mcpb` bundle: what it is, its questions, Install.

import AppKit
import SwiftUI

struct McpBundleInstallPanel: View {
    @Bindable var model: McpBundleInstallModel
    @Binding var saveGlobal: Bool
    let showsScopeToggle: Bool
    let onInstall: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if model.isLoading {
                MokunSpinner(size: .small)
            } else if let preview = model.preview {
                details(preview)
            }
            if let error = model.error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if model.preview != nil {
                footer
            }
        }
        .padding(16)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
        )
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 10) {
            MokunIconTile(systemImage: "shippingbox")
            VStack(alignment: .leading, spacing: 2) {
                Text(model.preview?.displayName ?? model.archiveURL.lastPathComponent)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if let byline {
                    Text(byline)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            MokunToolbarButton(systemImage: "xmark", help: "Close", action: onDismiss)
        }
    }

    private var byline: String? {
        guard let preview = model.preview else { return nil }
        if let author = preview.author {
            return String(localized: "Version \(preview.version) · \(author)", comment: "MCP bundle byline: version and author")
        }
        return String(localized: "Version \(preview.version)", comment: "MCP bundle byline without an author")
    }

    @ViewBuilder
    private func details(_ preview: McpBundlePreview) -> some View {
        if !preview.description.isEmpty {
            Text(preview.description)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        if let incompatibility = preview.incompatibility {
            Label(incompatibility, systemImage: "exclamationmark.triangle.fill")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.warning)
        }
        if !preview.tools.isEmpty {
            Text(String(localized: "Tools: \(preview.tools.map(\.name).joined(separator: ", "))", comment: "MCP bundle: the tool names it declares"))
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(2)
                .textSelection(.enabled)
        }
        ForEach(preview.userConfig) { field in
            McpBundleFieldRow(model: model, field: field)
        }
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 10) {
            if showsScopeToggle {
                Toggle(isOn: $saveGlobal) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Save for all chats")
                            .font(MokunType.chrome(MokunType.sectionTitle, weight: .medium))
                        Text(SurfaceModeCapabilities.mcpGlobalDetail)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
                .toggleStyle(.mokunRow)
            }
            HStack {
                if model.preview?.installed == true {
                    Text("Replaces the installed version.", comment: "MCP bundle install: a bundle of this name is installed already")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Spacer()
                Button(model.isInstalling ? String(localized: "Installing…") : String(localized: "Install"), action: onInstall)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(!model.canInstall)
                    .help(model.missingRequiredTitle.map { String(localized: "\($0) is required") } ?? "")
            }
        }
    }
}

/// One `user_config` question: a text, secret, number, switch or path answer.
private struct McpBundleFieldRow: View {
    @Bindable var model: McpBundleInstallModel
    let field: McpBundleField

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if field.type == "boolean" {
                Toggle(isOn: flag) { label }
                    .toggleStyle(.mokunRow)
            } else {
                label
                control
            }
        }
    }

    private var label: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(field.required ? "\(field.title) *" : field.title)
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
            if let description = field.description {
                Text(description)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder
    private var control: some View {
        if field.isPath && field.multiple {
            pathList
        } else if field.isPath {
            HStack(spacing: 8) {
                TextField("", text: text).settingsTextFieldChrome()
                Button(String(localized: "Choose…"), action: choosePath)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
            }
        } else if field.sensitive {
            SecureField("", text: text).settingsTextFieldChrome()
        } else {
            TextField("", text: text).settingsTextFieldChrome()
        }
    }

    private var pathList: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(model.lists[field.key] ?? [], id: \.self) { path in
                HStack(spacing: 6) {
                    Text(path)
                        .font(MokunType.mono(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer(minLength: 4)
                    MokunToolbarButton(systemImage: "minus.circle", help: "Remove") {
                        model.removePath(path, from: field)
                    }
                }
            }
            Button(String(localized: "Add…"), action: choosePath)
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
        }
    }

    private var text: Binding<String> {
        Binding(get: { model.texts[field.key] ?? "" }, set: { model.texts[field.key] = $0 })
    }

    private var flag: Binding<Bool> {
        Binding(get: { model.flags[field.key] ?? false }, set: { model.flags[field.key] = $0 })
    }

    private func choosePath() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = field.type == "directory"
        panel.canChooseFiles = field.type == "file"
        panel.allowsMultipleSelection = field.multiple
        panel.prompt = String(localized: "Choose")
        guard panel.runModal() == .OK else { return }
        for url in panel.urls { model.addPath(url, to: field) }
    }
}
