import SwiftUI

/// The host picker: the connected computer's name; the menu switches computers or pairs another.
struct MacPickerMenu: View {
    let current: CompanionHost
    @EnvironmentObject private var hostStore: HostStore
    @State private var showAdd = false

    var body: some View {
        Menu {
            ForEach(hostStore.hosts) { host in
                Button {
                    Haptics.selection()
                    hostStore.select(host)
                } label: {
                    if host.id == current.id {
                        Label(host.name, systemImage: "checkmark")
                    } else {
                        Text(host.name)
                    }
                }
            }
            Divider()
            Button {
                showAdd = true
            } label: {
                Label("Add computer", systemImage: "plus")
            }
        } label: {
            Label(current.name, systemImage: current.kind.symbol)
        }
        .accessibilityLabel("Switch \(current.kind.name)")
        .sheet(isPresented: $showAdd) { AddHostView() }
    }
}
