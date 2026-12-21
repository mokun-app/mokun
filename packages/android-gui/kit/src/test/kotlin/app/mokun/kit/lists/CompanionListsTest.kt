package app.mokun.kit.lists

import app.mokun.kit.contractJson
import java.time.ZoneId
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CompanionListsTest {
    private val table = contractJson("companion-lists").jsonObject

    private fun cases(key: String): List<JsonObject> = table.getValue(key).jsonArray.map { it.jsonObject }

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun JsonElement?.num(): Double? = if (this == null || this is JsonNull) null else jsonPrimitive.double

    private fun JsonElement?.flag(): Boolean? = if (this == null || this is JsonNull) null else jsonPrimitive.boolean

    private fun JsonElement?.strings(): List<String> = (this as? JsonArray)?.map { it.jsonPrimitive.content }.orEmpty()

    private fun JsonObject.label() = this["name"].text() ?: this["path"].text() ?: ""

    private fun row(o: JsonObject) = SessionRow(
        id = o.getValue("id").text()!!, projectId = o["projectId"].text(), projectName = o["projectName"].text(),
        updatedAt = o["updatedAt"].num(), workspaceRoot = o["workspaceRoot"].text(), kind = o["kind"].text(),
        projectIcon = o["projectIcon"].text(), projectColor = o["projectColor"].text(), projectPinned = o["projectPinned"].flag(),
        archivedAt = o["archivedAt"].num(), pinnedAt = o["pinnedAt"].num(), projectDesign = o["projectDesign"].flag(),
    )

    private fun rows(e: JsonElement?) = (e as? JsonArray)?.map { row(it.jsonObject) }.orEmpty()

    private fun zone(o: JsonObject) = ZoneId.of(o["timeZone"].text() ?: "UTC")

    private fun bucketName(b: SessionDateBucket) = when (b) {
        SessionDateBucket.PINNED -> "pinned"
        SessionDateBucket.TODAY -> "today"
        SessionDateBucket.YESTERDAY -> "yesterday"
        SessionDateBucket.PREVIOUS_WEEK -> "previousWeek"
        SessionDateBucket.OLDER -> "older"
    }

    @Test
    fun dateBuckets() {
        for (c in cases("dateBuckets")) {
            val items = c.getValue("rows").jsonArray.map { it.jsonObject }
            val got = SessionDateBucket.groups(
                items, c.getValue("nowMs").jsonPrimitive.long, zone(c),
                { it["pinned"].flag() ?: false }, { it.getValue("updatedMs").jsonPrimitive.long },
            ).map { (b, list) -> bucketName(b) to list.map { it.getValue("id").text()!! } }
            val want = c.getValue("groups").jsonArray.map { it.jsonObject.getValue("bucket").text()!! to it.jsonObject["ids"].strings() }
            assertEquals(want, got, c.label())
        }
    }

    @Test
    fun chatAge() {
        val now = 1_700_000_000_000L
        for (c in cases("chatAge")) {
            val updated = now - (c.getValue("secondsAgo").num()!! * 1000).toLong()
            val got = ChatAge.of(updated, now, ZoneId.of("UTC"))
            val want = c.getValue("expect").jsonObject
            val unit = want.getValue("unit").text()
            val value = want["value"]?.jsonPrimitive?.int
            val ok = when (unit) {
                "now" -> got == ChatAge.Now
                "minutes" -> got == ChatAge.Minutes(value!!)
                "hours" -> got == ChatAge.Hours(value!!)
                "days" -> got == ChatAge.Days(value!!)
                "date" -> got is ChatAge.Date && got.sameYear == want["sameYear"].flag()
                else -> false
            }
            assertTrue(ok, "${c.label()}: $got")
        }
    }

    private fun actions(list: List<ChatRowAction>) = list.map { it.name.lowercase() }

    @Test
    fun rowPolicyAndOrigin() {
        for (c in cases("rowPolicy")) {
            val r = SessionRow(
                id = "s", kind = c["kind"].text(),
                archivedAt = if (c["archived"].flag() == true) 1.0 else null,
                pinnedAt = if (c["pinned"].flag() == true) 1.0 else null,
            )
            assertEquals(c["leading"].strings(), actions(ChatRowPolicy.leadingSwipe(r)), c.label())
            assertEquals(c["trailing"].strings(), actions(ChatRowPolicy.trailingSwipe(r)), c.label())
            assertEquals(c["contextMenu"].strings(), actions(ChatRowPolicy.contextMenu(r)), c.label())
        }
        for ((name, want) in table.getValue("confirms").jsonObject) {
            assertEquals(want.jsonPrimitive.boolean, ChatRowAction.valueOf(name.uppercase()).requiresConfirmation, name)
        }
        for (c in cases("origin")) {
            val r = SessionRow(
                id = "s", kind = c["kind"].text(), projectId = c["projectId"].text(), projectName = c["projectName"].text(),
                projectIcon = c["projectIcon"].text(), projectColor = c["projectColor"].text(),
            )
            val want = c.getValue("expect").jsonObject
            val got: ChatRowOrigin = ChatRowOrigin.of(r)
            when (want.getValue("origin").text()) {
                "code" -> assertEquals(ChatRowOrigin.Code, got, c.label())
                "none" -> assertEquals(ChatRowOrigin.None, got, c.label())
                else -> assertEquals(
                    ChatRowOrigin.Project(want["name"].text(), want["icon"].text(), want["color"].text()), got, c.label(),
                )
            }
        }
    }

    @Test
    fun listLayoutAndArchivePage() {
        for (c in cases("listLayout")) {
            val scope = c.getValue("scope").text()!!.let { if (it == "recents") ChatListScope.Recents else ChatListScope.Project(it) }
            val layout = ChatsListLayout.make(rows(c["sessions"]), scope, c.getValue("nowMs").jsonPrimitive.long, zone(c))
            assertEquals(c["rows"].strings(), layout.rows.map { it.id }, c.label())
            assertEquals(c.getValue("archivedCount").jsonPrimitive.int, layout.archivedCount, c.label())
            assertEquals(c["showsArchiveRow"].flag(), layout.showsArchiveRow, c.label())
        }
        for (c in cases("archivePage")) {
            assertEquals(c["ids"].strings(), ChatsListLayout.archived(rows(c["sessions"])).map { it.id }, c.label())
        }
    }

    private fun entries(e: JsonElement?): List<ProjectEntry>? = (e as? JsonArray)?.map {
        val o = it.jsonObject
        ProjectEntry(
            id = o["id"].text()!!, name = o["name"].text()!!, workspaceRoot = o["workspaceRoot"].text(), icon = o["icon"].text(),
            color = o["color"].text(), pinned = o["pinned"].flag() ?: false, isDesign = o["isDesign"].flag() ?: false,
            archived = o["archived"].flag() ?: false, purpose = o["purpose"].text() ?: "",
            fileCount = o["fileCount"]?.jsonPrimitive?.int ?: 0, hasInstructions = o["hasInstructions"].flag() ?: false,
        )
    }

    private fun facts(g: ProjectGroup) = listOf(
        g.id, g.name, g.sessions.map { it.id }, g.workspaceRoot, g.icon, g.color, g.pinned, g.archived, g.purpose, g.fileCount, g.hasInstructions,
    )

    private fun wanted(o: JsonObject) = listOf(
        o["id"].text(), o["name"].text(), o["sessionIds"].strings(), o["workspaceRoot"].text(), o["icon"].text(), o["color"].text(),
        o["pinned"].flag(), o["archived"].flag(), o["purpose"].text(), o["fileCount"]?.jsonPrimitive?.int, o["hasInstructions"].flag(),
    )

    @Test
    fun projectCatalog() {
        for (c in cases("projectCatalog")) {
            val catalog = entries(c["catalog"])
            val kept = ProjectCatalog.reconcile(rows(c["sessions"]), catalog)
            (c["reconciled"] as? JsonArray)?.let { want ->
                val wantRows = want.map { it.jsonObject }.map {
                    listOf(it["id"].text(), it["projectName"].text(), it["projectIcon"].text(), it["projectColor"].text(), it["projectPinned"].flag())
                }
                assertEquals(wantRows, kept.map { listOf(it.id, it.projectName, it.projectIcon, it.projectColor, it.projectPinned) }, c.label())
            }
            assertEquals(c.getValue("groups").jsonArray.map { wanted(it.jsonObject) }, ProjectCatalog.groups(kept, catalog).map(::facts), c.label())
            assertEquals(
                c.getValue("archivedGroups").jsonArray.map { wanted(it.jsonObject) },
                ProjectCatalog.archivedGroups(kept, catalog).map(::facts), c.label(),
            )
        }
    }

    @Test
    fun libraryCategoriesAndFilters() {
        val library = table.getValue("library").jsonObject
        fun name(c: LibraryCategory) = when (c) {
            LibraryCategory.WEB_PAGES -> "webPages"
            else -> c.name.lowercase()
        }
        fun parse(s: String) = LibraryCategory.entries.first { name(it) == s }
        assertEquals(library["chips"].strings(), LibraryCategory.chips.map(::name))
        for (c in library.getValue("category").jsonArray.map { it.jsonObject }) {
            assertEquals(c["category"].text(), name(LibraryCategory.of(c["path"].text()!!, c["specKind"].text())), c.label())
        }
        for (c in library.getValue("present").jsonArray.map { it.jsonObject }) {
            assertEquals(c["chips"].strings(), LibraryCategory.present(c["categories"].strings().map(::parse)).map(::name))
        }
        fun filterName(f: ProjectFilesFilter) = when (f) {
            ProjectFilesFilter.FROM_CHATS -> "fromChats"
            ProjectFilesFilter.IN_CONTEXT -> "inContext"
            else -> f.name.lowercase()
        }
        for (c in library.getValue("filterVisible").jsonArray.map { it.jsonObject }) {
            val counts = c.getValue("counts").jsonObject
            val byFilter = ProjectFilesFilter.entries.associateWith { counts.getValue(filterName(it)).jsonPrimitive.int }
            val selected = ProjectFilesFilter.entries.first { filterName(it) == c["selected"].text() }
            assertEquals(c["visible"].strings(), ProjectFilesFilter.visible(byFilter, selected).map(::filterName), c.label())
        }
    }

    @Test
    fun drawerGestures() {
        val drawer = table.getValue("drawer").jsonObject
        val k = drawer.getValue("constants").jsonObject
        assertEquals(k["widthFraction"].num(), DrawerGesture.WIDTH_FRACTION)
        assertEquals(k["openZoneFraction"].num(), DrawerGesture.OPEN_ZONE_FRACTION)
        assertEquals(k["horizontalBias"].num(), DrawerGesture.HORIZONTAL_BIAS)
        assertEquals(k["minimumTravel"].num(), DrawerGesture.MINIMUM_TRAVEL)
        assertEquals(k["drawerParallax"].num(), DrawerGesture.DRAWER_PARALLAX)
        assertEquals(k["edgeSlack"].num(), DrawerGesture.EDGE_SLACK)
        assertEquals(k["cardRadius"].num(), DrawerGesture.CARD_RADIUS)
        fun list(key: String) = drawer.getValue(key).jsonArray.map { it.jsonObject }
        fun JsonObject.d(key: String) = this[key].num() ?: 0.0
        for (c in list("width")) assertEquals(c.d("width"), DrawerGesture.width(c.d("container")), 1e-9)
        for (c in list("opens")) {
            assertEquals(c["expect"].flag(), DrawerGesture.opens(c.d("startX"), c.d("dx"), c.d("dy"), c.d("container")), c.label())
        }
        for (c in list("closes")) assertEquals(c["expect"].flag(), DrawerGesture.closes(c.d("dx"), c.d("dy")), c.label())
        for (c in list("owner")) {
            val got = DrawerGesture.owner(c["open"].flag() ?: false, c.d("startX"), c.d("dx"), c.d("dy"), c.d("container"))
            assertEquals(c["expect"].text(), got.name.lowercase(), c.label())
        }
        for (c in list("contentKeepsRightwardDrag")) {
            val got = DrawerGesture.contentKeepsRightwardDrag(c.d("offsetX"), c.d("leadingInset"), c.d("contentWidth"), c.d("viewportWidth"))
            assertEquals(c["expect"].flag(), got, c.label())
        }
        for (c in list("drawerOffset")) assertEquals(c.d("expect"), DrawerGesture.drawerOffset(c.d("progress"), c.d("width")), 1e-9, c.label())
        for (c in list("progress")) {
            assertEquals(c.d("expect"), DrawerGesture.progress(c["open"].flag() ?: false, c.d("drag"), c.d("width")), 1e-9, c.label())
        }
        for (c in list("settlesOpen")) {
            assertEquals(c["expect"].flag(), DrawerGesture.settlesOpen(c["open"].flag() ?: false, c.d("predictedTravel"), c.d("width")), c.label())
        }
    }

    @Test
    fun shellDecisions() {
        val shell = table.getValue("shell").jsonObject
        fun list(key: String) = shell.getValue(key).jsonArray.map { it.jsonObject }
        assertEquals(shell["visibleRepos"]?.jsonPrimitive?.int, ChatShellPolicy.VISIBLE_REPOS)
        assertEquals(shell["genericProjectId"].text(), SessionRow.GENERIC_PROJECT_ID)
        fun listed(e: JsonElement?) = (e as? JsonArray).orEmpty().map {
            SessionRow(it.jsonObject["id"].text()!!, archivedAt = if (it.jsonObject["archived"].flag() == true) 1.0 else null)
        }
        for (c in list("chatLeftList")) {
            assertEquals(c["expect"].flag(), ChatShellPolicy.chatLeftList(c["id"].text()!!, listed(c["old"]), listed(c["new"])), c.label())
        }
        for (c in list("asksBeforeLeaving")) {
            val got = ChatShellPolicy.asksBeforeLeaving(c["current"].text()!!, c["next"].text()!!, c["incognito"].flag()!!)
            assertEquals(c["expect"].flag(), got, c.label())
        }
        for (c in list("createRequest")) {
            val (id, incognito) = ChatShellPolicy.createRequest(c["projectId"].text(), c["incognito"].flag()!!)
            val want = c.getValue("expect").jsonObject
            assertEquals(want["chatProjectId"].text(), id, c.label())
            assertEquals(want["incognito"].flag(), incognito, c.label())
        }
        for (c in list("pickerTitle")) assertEquals(c["title"].text(), ChatShellPolicy.pickerTitle(c["codeName"].text(), c["projectName"].text()), c.label())
        for (c in list("projectChoices")) {
            val groups = c.getValue("groups").jsonArray.map { it.jsonObject }.map {
                ProjectGroup(
                    id = it["id"].text()!!, name = "P", workspaceRoot = null, icon = null, color = null,
                    archived = it["archived"].flag() ?: false,
                    sessions = if (it["design"].flag() == true) listOf(SessionRow("d", projectDesign = true)) else emptyList(),
                )
            }
            assertEquals(c["ids"].strings(), ChatShellPolicy.projectChoices(groups).map { it.id }, c.label())
        }
        for (c in list("pickerLayout")) {
            val repos = List(c.getValue("repos").jsonPrimitive.int) { "r$it" }
            val (shown, more) = ChatShellPolicy.splitRepos(repos, c["enabled"].flag()!!)
            assertEquals(c.getValue("visible").jsonPrimitive.int, shown.size, c.label())
            assertEquals(c.getValue("more").jsonPrimitive.int, more.size, c.label())
        }
        for (c in list("notificationTarget")) {
            val found = ChatShellPolicy.notificationTarget(c["sessionId"].text()!!, c["sessions"].strings().map { SessionRow(it) }) != null
            assertEquals(c["found"].flag(), found, c.label())
        }
    }
}
