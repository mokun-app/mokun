package app.mokun.kit.speech

import java.io.File
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** The two synthesis engines of the speech plane; [id] is the runtime's engine id. */
public enum class SpeechEngine(public val id: String) {
    /** 31 languages, no Chinese. */
    Supertonic("supertonic"),

    /** Mandarin with English words. */
    KokoroChinese("kokoro-zh"),
    ;

    public companion object {
        public fun of(id: String): SpeechEngine? = entries.firstOrNull { it.id == id }
    }
}

/** One model file the computer lists (`GET api/speech/models`). */
@Serializable
public data class SpeechModelFile(
    /** Relative path inside the engine folder, `/`-separated. */
    val name: String,
    val size: Long,
    val sha256: String,
)

@Serializable
public data class SpeechModelEngineEntry(
    val id: String,
    /** Changes whenever the staged files change. */
    val version: String,
    val files: List<SpeechModelFile>,
)

/** The computer's list of the engines it has staged; an engine id this build does not know is ignored. */
@Serializable
public data class SpeechModelManifest(val engines: List<SpeechModelEngineEntry>) {
    public fun entry(engine: SpeechEngine): SpeechModelEngineEntry? = engines.firstOrNull { it.id == engine.id }

    public companion object {
        private val json = Json { ignoreUnknownKeys = true }

        public fun parse(text: String): SpeechModelManifest? = runCatching { json.decodeFromString(serializer(), text) }.getOrNull()
    }
}

/** Which files of an engine folder synthesis reads (mirrors the runtime's `speech-model-paths.ts`). */
public object SpeechEngineFiles {
    public fun required(engine: SpeechEngine): List<String> = when (engine) {
        SpeechEngine.Supertonic -> listOf(
            "duration_predictor.int8.onnx", "text_encoder.int8.onnx", "vector_estimator.int8.onnx",
            "vocoder.int8.onnx", "tts.json", "unicode_indexer.bin", "voice.bin",
        )
        SpeechEngine.KokoroChinese -> listOf("voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-zh.txt")
    }

    /** Kokoro ships its model as `model.int8.onnx` or, unquantized, `model.onnx`. */
    public val kokoroModels: List<String> = listOf("model.int8.onnx", "model.onnx")

    /** Rule FSTs of the Chinese engine; those the folder holds are passed on, comma-joined. */
    public val kokoroRuleFsts: List<String> = listOf("date-zh.fst", "number-zh.fst", "phone-zh.fst")

    public fun isComplete(engine: SpeechEngine, names: Set<String>): Boolean {
        if (!required(engine).all(names::contains)) return false
        return engine != SpeechEngine.KokoroChinese || kokoroModels.any(names::contains)
    }

    /** Files no engine configuration reads: the Chinese word-segmentation dictionary folder. */
    public fun isNeeded(name: String): Boolean = !name.startsWith("dict/")
}

/** A manifest `name` is a path the computer chose: it may only ever point inside the engine folder. */
public object SpeechModelPath {
    /** The `/`-separated components of [name], null unless every one is a plain file or folder name. */
    public fun components(name: String): List<String>? {
        if (name.isEmpty() || name.startsWith("/") || '\\' in name || '\u0000' in name) return null
        val parts = name.split('/')
        return parts.takeIf { it.all { part -> part.isNotEmpty() && part != "." && part != ".." } }
    }

    /** [name] below [folder]; null for a name that would leave it. */
    public fun resolve(name: String, folder: File): File? {
        val parts = components(name) ?: return null
        val root = folder.toPath().toAbsolutePath().normalize()
        val resolved = parts.fold(root) { path, part -> path.resolve(part) }.normalize()
        return resolved.takeIf { it != root && it.startsWith(root) }?.toFile()
    }

    /** The route segments of a file (`supertonic`, `dict`, `x.bin`); the HTTP layer escapes each one. */
    public fun routeSegments(engine: SpeechEngine, name: String): List<String>? = components(name)?.let { listOf(engine.id) + it }
}

/** What a finished install leaves in the engine folder (`.installed.json`). */
@Serializable
public data class SpeechInstalledRecord(val version: String, val files: List<SpeechModelFile>)

/** Why a plan cannot be made. */
public sealed class SpeechPlanFailure(message: String) : Exception(message) {
    public data object EngineNotOnComputer : SpeechPlanFailure("engine not on the computer")

    public data object IncompleteEngine : SpeechPlanFailure("engine incomplete")

    public class UnsafeFileName(public val name: String) : SpeechPlanFailure("unsafe file name")
}

/** What a download has to fetch for one engine, given what is installed. */
public data class SpeechModelPlan(
    val engine: SpeechEngine,
    val version: String,
    /** Every file the installed folder will hold. */
    val files: List<SpeechModelFile>,
    /** Files of the installed folder that stay as they are (same name, size and digest). */
    val reusable: List<SpeechModelFile>,
    val toDownload: List<SpeechModelFile>,
    /** The version the folder holds now; null when the engine is not installed. */
    val installedVersion: String?,
) {
    val downloadBytes: Long get() = toDownload.sumOf { it.size }
    val totalBytes: Long get() = files.sumOf { it.size }
    val isUpToDate: Boolean get() = installedVersion == version && toDownload.isEmpty()

    public companion object {
        /** Throws [SpeechPlanFailure]. */
        public fun make(engine: SpeechEngine, manifest: SpeechModelManifest, installed: SpeechInstalledRecord?): SpeechModelPlan {
            val entry = manifest.entry(engine) ?: throw SpeechPlanFailure.EngineNotOnComputer
            val wanted = entry.files.filter { SpeechEngineFiles.isNeeded(it.name) }
            wanted.firstOrNull { SpeechModelPath.components(it.name) == null }?.let { throw SpeechPlanFailure.UnsafeFileName(it.name) }
            if (!SpeechEngineFiles.isComplete(engine, wanted.map { it.name }.toSet())) throw SpeechPlanFailure.IncompleteEngine
            val held = installed?.files.orEmpty().toSet()
            return SpeechModelPlan(
                engine, entry.version, wanted,
                reusable = wanted.filter { it in held }, toDownload = wanted.filter { it !in held },
                installedVersion = installed?.version,
            )
        }
    }
}
