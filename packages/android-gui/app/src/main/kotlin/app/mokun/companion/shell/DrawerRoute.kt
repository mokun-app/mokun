package app.mokun.companion.shell

/** Where the drawer is: its first page, the projects list (and the archived ones), one project's page, or the code pages. */
sealed interface DrawerRoute {
    data object Root : DrawerRoute

    data object Projects : DrawerRoute

    data object ArchivedProjects : DrawerRoute

    data class Project(val id: String) : DrawerRoute

    data object Code : DrawerRoute

    data class CodeProject(val id: String) : DrawerRoute

    /** The page one step up: a project goes back to the projects list, a repo to the Code page. */
    val parent: DrawerRoute
        get() = when (this) {
            Root, Projects, Code -> Root
            ArchivedProjects, is Project -> Projects
            is CodeProject -> Code
        }

    companion object {
        fun encode(route: DrawerRoute): String = when (route) {
            Root -> "root"
            Projects -> "projects"
            ArchivedProjects -> "archived"
            is Project -> "project:${route.id}"
            Code -> "code"
            is CodeProject -> "repo:${route.id}"
        }

        fun decode(text: String?): DrawerRoute = when {
            text == "projects" -> Projects
            text == "archived" -> ArchivedProjects
            text == "code" -> Code
            text?.startsWith("project:") == true -> Project(text.removePrefix("project:"))
            text?.startsWith("repo:") == true -> CodeProject(text.removePrefix("repo:"))
            else -> Root
        }
    }
}
