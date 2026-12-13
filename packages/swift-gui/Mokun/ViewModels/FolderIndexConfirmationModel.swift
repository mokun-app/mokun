import Foundation
import Observation

/// Asks before a folder joins the document index (a project's read-only folder
/// or a chat's working folder): the dialog opens at once and fills in the
/// runtime's plan (files, size, rough time) as soon as it arrives. The plan is
/// advice, never a gate — no plan, a failed call or a slow one leaves a plain
/// confirmation, and adding the folder stays possible throughout.
@MainActor
@Observable
final class FolderIndexConfirmationModel {
    struct Request: Equatable {
        let id: UUID
        let folderPath: String
        var plan: FolderIndexPlan?
        /// Still waiting for the plan; false after it arrived or the wait ran out.
        var isLoading: Bool
    }

    /// How long the dialog says "checking" before it settles for the plain confirmation.
    static let planTimeoutSeconds: Double = 5

    private(set) var request: Request?
    private(set) var isPresented = false
    private var decision: CheckedContinuation<Bool, Never>?
    private var planTask: Task<Void, Never>?
    private var timeoutTask: Task<Void, Never>?

    var presentation: FolderIndexPlanPresentation? {
        request.map {
            FolderIndexPlanPresentation(
                folderName: ($0.folderPath as NSString).lastPathComponent,
                plan: $0.plan,
                isLoading: $0.isLoading
            )
        }
    }

    /// True when the user agreed to add and index the folder. A request still open is declined.
    func confirm(path: String, planner: FolderIndexPlanning) async -> Bool {
        resolve(false)
        let id = UUID()
        request = Request(id: id, folderPath: path, plan: nil, isLoading: true)
        isPresented = true
        planTask = Task { [weak self] in
            let plan = await planner.folderIndexPlan(path: path)
            guard let self, !Task.isCancelled, self.request?.id == id else { return }
            self.request?.plan = plan
            self.request?.isLoading = false
        }
        timeoutTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.planTimeoutSeconds * 1_000_000_000))
            guard let self, !Task.isCancelled, self.request?.id == id else { return }
            self.request?.isLoading = false
        }
        return await withCheckedContinuation { continuation in
            decision = continuation
        }
    }

    func resolve(_ approved: Bool) {
        planTask?.cancel()
        timeoutTask?.cancel()
        planTask = nil
        timeoutTask = nil
        request = nil
        isPresented = false
        let pending = decision
        decision = nil
        pending?.resume(returning: approved)
    }

    /// The sheet's binding: closing it without a button (Esc) declines. A button
    /// closes the sheet first and runs its action right after, so the decline waits one turn.
    func sheetPresentationChanged(_ presented: Bool) {
        guard !presented, let id = request?.id else { return }
        isPresented = false
        Task { [weak self] in
            guard let self, self.request?.id == id else { return }
            self.resolve(false)
        }
    }

    nonisolated static func isDirectory(_ url: URL) -> Bool {
        (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
    }
}
