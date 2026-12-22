package app.mokun.companion.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechModelFile
import app.mokun.kit.speech.SpeechPlanFailure
import java.io.File
import java.io.IOException
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody

private val BASE = "https://computer.example:18791/".toHttpUrl()
private val BYTES = ByteArray(1000) { (it % 251).toByte() }
private val FILE = SpeechModelFile("dict/part one.bin", BYTES.size.toLong(), "00")

/** A computer that answers from [answer]; [seen] holds what it was asked. */
private class Computer(val answer: (Request) -> Response) {
    val seen = mutableListOf<Request>()
    val client: OkHttpClient = OkHttpClient.Builder().addInterceptor(Interceptor { chain -> chain.request().also { seen += it }.let(answer) }).build()

    fun transport() = PinnedSpeechTransport(client) { BASE }
}

private fun reply(request: Request, code: Int, body: ByteArray = ByteArray(0)): Response =
    Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("x").body(body.toResponseBody()).build()

class PinnedSpeechTransportTest {
    private val dir: File = Files.createTempDirectory("speech-transport").toFile().also { it.deleteOnExit() }

    @Test
    fun `reads the manifest and treats a computer without the route as one without engines`() {
        val manifest = """{"engines":[{"id":"supertonic","version":"1","files":[]}]}"""
        assertEquals("1", Computer { reply(it, 200, manifest.toByteArray()) }.transport().manifest().engines.single().version)
        assertEquals(emptyList(), Computer { reply(it, 404) }.transport().manifest().engines)
        assertFailsWith<IOException> { Computer { reply(it, 500) }.transport().manifest() }
        assertFailsWith<IOException> { Computer { reply(it, 200, "nope".toByteArray()) }.transport().manifest() }
    }

    @Test
    fun `asks for the file below its engine, one escaped segment per name part`() {
        val computer = Computer { reply(it, 200, BYTES) }
        computer.transport().download(FILE, SpeechEngine.Supertonic, File(dir, "a.part"), 0, { false }) {}
        assertEquals("/api/speech/models/supertonic/dict/part%20one.bin", computer.seen.single().url.encodedPath)
        assertEquals(null, computer.seen.single().header("Range"))
    }

    @Test
    fun `resumes with a range and appends the rest`() {
        val target = File(dir, "b.part").also { it.writeBytes(BYTES.copyOf(400)) }
        val computer = Computer { reply(it, 206, BYTES.copyOfRange(400, 1000)) }
        val reported = mutableListOf<Long>()
        computer.transport().download(FILE, SpeechEngine.Supertonic, target, 400, { false }) { reported += it }
        assertEquals("bytes=400-", computer.seen.single().header("Range"))
        assertEquals(BYTES.toList(), target.readBytes().toList())
        assertEquals(1000L, reported.last())
    }

    @Test
    fun `a server that ignores the range sends everything again`() {
        val target = File(dir, "c.part").also { it.writeBytes(ByteArray(400) { 9 }) }
        Computer { reply(it, 200, BYTES) }.transport().download(FILE, SpeechEngine.Supertonic, target, 400, { false }) {}
        assertEquals(BYTES.toList(), target.readBytes().toList())
    }

    @Test
    fun `a short body, an error status and an unsafe name are refused`() {
        val target = File(dir, "d.part")
        assertFailsWith<IOException> {
            Computer { reply(it, 200, BYTES.copyOf(10)) }.transport().download(FILE, SpeechEngine.Supertonic, target, 0, { false }) {}
        }
        assertFailsWith<IOException> {
            Computer { reply(it, 404) }.transport().download(FILE, SpeechEngine.Supertonic, target, 0, { false }) {}
        }
        val unsafe = SpeechModelFile("../x", 1, "00")
        assertFailsWith<SpeechPlanFailure.UnsafeFileName> {
            Computer { reply(it, 200, BYTES) }.transport().download(unsafe, SpeechEngine.Supertonic, target, 0, { false }) {}
        }
        assertNotNull(target)
    }

    @Test
    fun `a cancel stops the write`() {
        val target = File(dir, "e.part")
        assertFailsWith<java.util.concurrent.CancellationException> {
            Computer { reply(it, 200, BYTES) }.transport().download(FILE, SpeechEngine.Supertonic, target, 0, { true }) {}
        }
    }
}
