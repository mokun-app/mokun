package app.mokun.kit.contracts

/**
 * The actions that cannot be taken back. An irreversible one (`confirm`) asks first in a modal
 * dialog; a reversible one never asks. The dialog's title, consequence and button text are the
 * client's string resources, looked up by `id`.
 */
public object DestructiveActions {
    /** Every row of the shared table that the Android client offers and confirms. */
    public val confirmIds: Set<String> = setOf(
        "session.delete",
        "session.worktree.discard",
        "project.delete",
        "design.folder.delete",
        "design.project.delete",
        "design.chat.delete",
        "design.system.remove",
        "agent.delete",
        "agent.edits.discard",
        "library.remove",
        "explorer.delete",
        "editor.discard",
        "changes.discard",
        "commit.undo",
        "browser.signOut",
        "mcp.server.delete",
        "memory.delete",
        "memory.clearAll",
        "import.undo",
        "knowledge.index.delete",
        "skill.delete",
        "skill.hookApproval.revoke",
        "settings.reset",
        "settings.import",
        "backup.replace",
        "message.restore",
        "provider.remove",
        "localModel.delete",
    )

    /** Reversible rows the Android client may offer: they never open a dialog. */
    public val quietIds: Set<String> = setOf("session.archive", "officePack.remove")

    public fun needsConfirmation(id: String): Boolean = id in confirmIds
}
