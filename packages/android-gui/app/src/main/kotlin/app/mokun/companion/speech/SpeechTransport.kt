package app.mokun.companion.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechModelFile
import app.mokun.kit.speech.SpeechModelManifest
import app.mokun.kit.speech.SpeechModelPath
import app.mokun.kit.speech.SpeechModelTransport
import app.mokun.kit.speech.SpeechPlanFailure
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.CancellationException
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * The computer's speech model files over the pinned client: `GET api/speech/models` (the manifest) and
 * `GET api/speech/models/<engine>/<file>` with a byte range to resume. The token and the pin are the
 * client's. Calls block: the installer runs them on a worker thread.
 */
internal class PinnedSpeechTransport(private val client: OkHttpClient, private val base: () -> HttpUrl?) : SpeechModelTransport {
    override fun manifest(): SpeechModelManifest {
        val url = (base() ?: throw IOException("no connection")).newBuilder().addPathSegments("api/speech/models").build()
        client.newCall(Request.Builder().url(url).get().build()).execute().use { response ->
            // A computer from before the speech plane has no such route: it has no engine to give.
            if (response.code == HTTP_NOT_FOUND) return SpeechModelManifest(emptyList())
            if (!response.isSuccessful) throw IOException("manifest: status ${response.code}")
            return SpeechModelManifest.parse(response.body.string()) ?: throw IOException("manifest: unreadable")
        }
    }

    override fun download(
        file: SpeechModelFile,
        engine: SpeechEngine,
        destination: File,
        resumeAt: Long,
        isCancelled: () -> Boolean,
        progress: (Long) -> Unit,
    ) {
        val segments = SpeechModelPath.routeSegments(engine, file.name) ?: throw SpeechPlanFailure.UnsafeFileName(file.name)
        val url = (base() ?: throw IOException("no connection")).newBuilder().addPathSegments("api/speech/models").apply {
            segments.forEach(::addPathSegment)
        }.build()
        val request = Request.Builder().url(url).get().apply { if (resumeAt > 0) header("Range", "bytes=$resumeAt-") }.build()
        client.newCall(request).execute().use { response ->
            val start = when (response.code) {
                HTTP_PARTIAL -> resumeAt
                // A server that ignored the range sends the whole file: start over.
                HTTP_OK -> 0L
                else -> throw IOException("${file.name}: status ${response.code}")
            }
            val written = write(response.body.source(), destination, start, isCancelled, progress)
            if (written != file.size) throw IOException("${file.name}: ${file.size} bytes expected, $written arrived")
        }
    }

    private fun write(source: okio.BufferedSource, destination: File, start: Long, isCancelled: () -> Boolean, progress: (Long) -> Unit): Long {
        destination.parentFile?.mkdirs()
        RandomAccessFile(destination, "rw").use { out ->
            out.setLength(start)
            out.seek(start)
            var written = start
            val buffer = ByteArray(BLOCK)
            while (true) {
                if (isCancelled()) throw CancellationException()
                val read = source.read(buffer)
                if (read < 0) return written
                out.write(buffer, 0, read)
                written += read
                progress(written)
            }
        }
    }

    private companion object {
        const val HTTP_OK = 200
        const val HTTP_PARTIAL = 206
        const val HTTP_NOT_FOUND = 404

        /**
         * Bytes per read of a model download.
         * @provenance design
         */
        const val BLOCK = 64 * 1024
    }
}

/** Stands in while no computer is connected: an engine that is installed still speaks. */
internal object UnreachableSpeechTransport : SpeechModelTransport {
    override fun manifest(): SpeechModelManifest = throw IOException("no connection")

    override fun download(file: SpeechModelFile, engine: SpeechEngine, destination: File, resumeAt: Long, isCancelled: () -> Boolean, progress: (Long) -> Unit) =
        throw IOException("no connection")
}
