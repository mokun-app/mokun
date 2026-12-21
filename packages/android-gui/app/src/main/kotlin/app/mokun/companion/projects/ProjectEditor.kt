package app.mokun.companion.projects

import app.mokun.companion.chats.ChatProjectGroup
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** What the editor knows of the project's instructions: a read that failed is not "none", and is never saved as empty. */
sealed interface InstructionsState {
    data object Loading : InstructionsState

    data class Loaded(val text: String) : InstructionsState

    data object Failed : InstructionsState
}

data class EditorUi(
    val name: String,
    val icon: String,
    val color: String,
    val instructions: String = "",
    val instructionsState: InstructionsState = InstructionsState.Loaded(""),
    val creating: Boolean,
    val saving: Boolean = false,
    val failure: ProjectFailure? = null,
    /** Set once the computer holds the project: the sheet is done. */
    val savedId: String? = null,
) {
    val canSave: Boolean get() = name.isNotBlank() && !saving
    val instructionsEditable: Boolean get() = instructionsState !is InstructionsState.Loading
}

/**
 * The create / edit sheet's state. Only what the person changed is sent, so an unread or failed read of the
 * instructions can never overwrite them; a create whose follow-up (the instructions) failed turns the next
 * save into an edit of the project it made.
 */
class ProjectEditor private constructor(
    private val scope: CoroutineScope,
    private val calls: ProjectCalls,
    private val original: ChatProjectGroup?,
    initial: EditorUi,
) {
    private val _ui = MutableStateFlow(initial)
    val ui: StateFlow<EditorUi> = _ui.asStateFlow()
    private var createdId: String? = null
    private var instructionsEdited = false
    private var loadedInstructions: String? = null

    fun setName(value: String) = _ui.update { it.copy(name = value, failure = null) }

    fun setIcon(value: String) = _ui.update { it.copy(icon = value) }

    fun setColor(value: String) = _ui.update { it.copy(color = value) }

    fun setInstructions(value: String) {
        if (!_ui.value.instructionsEditable) return
        instructionsEdited = true
        _ui.update { it.copy(instructions = value, instructionsState = if (it.instructionsState is InstructionsState.Failed) it.instructionsState else InstructionsState.Loaded(value)) }
    }

    /** Reads the instructions of the project being edited; also the retry after a failed read. */
    fun loadInstructions() {
        val id = original?.id ?: return
        _ui.update { it.copy(instructionsState = InstructionsState.Loading) }
        scope.launch {
            val result = calls.detail(id)
            _ui.update { state ->
                when (result) {
                    is HostResult.Done -> {
                        val text = result.value.instructions.orEmpty()
                        loadedInstructions = text
                        state.copy(instructions = text, instructionsState = InstructionsState.Loaded(text))
                    }
                    else -> state.copy(instructionsState = InstructionsState.Failed)
                }
            }
        }
    }

    fun save() {
        val state = _ui.value
        if (!state.canSave) return
        _ui.update { it.copy(saving = true, failure = null) }
        scope.launch {
            val failure = persist(state)
            _ui.update { it.copy(saving = false, failure = failure, savedId = if (failure == null) (createdId ?: original?.id) else null) }
        }
    }

    private suspend fun persist(state: EditorUi): ProjectFailure? {
        val existing = createdId ?: original?.id
        val name = state.name.trim()
        if (existing == null) {
            val made = calls.create(name, state.icon, state.color)
            val project = (made as? HostResult.Done)?.value ?: return made.failure()
            createdId = project.id
            if (state.instructions.isBlank()) return null
            return calls.update(project.id, ProjectEdit(instructions = state.instructions)).failure()
        }
        val changed = if (original != null && createdId == null) changes(state, name) else ProjectEdit(name, state.icon, state.color, instructions = state.instructions.takeIf { instructionsEdited || createdId != null })
        if (changed == ProjectEdit()) return null
        return calls.update(existing, changed).failure()
    }

    private fun changes(state: EditorUi, name: String): ProjectEdit = ProjectEdit(
        name = name.takeIf { it != original?.name },
        icon = state.icon.takeIf { it != (original?.icon ?: ProjectAppearance.DEFAULT_ICON) },
        color = state.color.takeIf { it != (original?.color ?: ProjectAppearance.DEFAULT_COLOR) },
        instructions = state.instructions.takeIf { instructionsEdited && it != loadedInstructions && state.instructionsEditable },
    )

    companion object {
        fun create(scope: CoroutineScope, calls: ProjectCalls): ProjectEditor = ProjectEditor(
            scope, calls, null,
            EditorUi("", ProjectAppearance.DEFAULT_ICON, ProjectAppearance.DEFAULT_COLOR, creating = true),
        )

        fun edit(scope: CoroutineScope, calls: ProjectCalls, project: ChatProjectGroup): ProjectEditor =
            ProjectEditor(
                scope, calls, project,
                EditorUi(
                    project.name, project.icon ?: ProjectAppearance.DEFAULT_ICON, project.color ?: ProjectAppearance.DEFAULT_COLOR,
                    instructionsState = InstructionsState.Loading, creating = false,
                ),
            ).also { it.loadInstructions() }
    }
}
