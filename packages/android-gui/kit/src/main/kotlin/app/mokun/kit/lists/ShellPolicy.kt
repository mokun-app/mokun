package app.mokun.kit.lists

/** The shell's small decisions about the open chat and the draft behind New chat. */
public object ChatShellPolicy {
    /** Repos listed before the rest fold into "More". */
    public const val VISIBLE_REPOS: Int = 8

    /** The open chat left the list (deleted) or was archived: the main screen falls back to a new draft. */
    public fun chatLeftList(id: String, old: List<SessionRow>, new: List<SessionRow>): Boolean {
        if (old.none { it.id == id }) return false
        val now = new.firstOrNull { it.id == id } ?: return true
        return now.isArchived
    }

    /** Switching away from an incognito chat deletes it, so it asks first; staying on it asks nothing. */
    public fun asksBeforeLeaving(current: String, next: String, currentIsIncognito: Boolean): Boolean =
        currentIsIncognito && current != next

    /** The row a tapped notification opens; null while the list does not hold it (the caller refreshes once). */
    public fun notificationTarget(sessionId: String, sessions: List<SessionRow>): SessionRow? = sessions.firstOrNull { it.id == sessionId }

    /** The `createSession` arguments: a chat without a project sends no project id, an incognito chat sends no project at all. */
    public fun createRequest(projectId: String?, incognito: Boolean): Pair<String?, Boolean> =
        if (incognito) null to true else projectId to false

    /** The picker's title: the repo of a code draft, else the chat project; null means the generic title. */
    public fun pickerTitle(codeName: String?, projectName: String?): String? = codeName ?: projectName

    /** The chat projects a draft may start in: Design projects never qualify, nor does an archived one. */
    public fun projectChoices(groups: List<ProjectGroup>): List<ProjectGroup> =
        groups.filter { !it.archived && it.sessions.none { chat -> chat.isDesignProject } }

    /** The repos listed directly, then those behind "More". */
    public fun <T> splitRepos(repos: List<T>, enabled: Boolean): Pair<List<T>, List<T>> {
        val shown = if (enabled) repos else emptyList()
        return shown.take(VISIBLE_REPOS) to shown.drop(VISIBLE_REPOS)
    }
}
