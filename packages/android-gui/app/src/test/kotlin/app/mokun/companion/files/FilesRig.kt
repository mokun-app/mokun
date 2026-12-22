package app.mokun.companion.files

import app.mokun.client.api.CompanionDownloads
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.testing.FakeGateway
import java.io.File
import java.nio.file.Files

/** A chat's files read from a scripted computer, with copies in a throw-away folder. */
internal class FilesRig(val gateway: FakeGateway = FakeGateway().start(), sessionId: String = "s1", workspace: app.mokun.companion.projects.HostLine? = null) : AutoCloseable {
    val copies: File = Files.createTempDirectory("copies").toFile()
    private val http = PinnedHttp(gateway.fingerprint, { DeviceToken(FakeGateway.DEFAULT_TOKEN) }, object : ClientHeaders {
        override fun uiLocale() = "en-US"

        override fun timeZoneId() = "Europe/Berlin"
    })
    val downloads = CompanionDownloads(http, { gateway.baseUrl })
    val files = ChatFiles(sessionId, downloads, workspace, copies)

    override fun close() {
        gateway.close()
        copies.deleteRecursively()
    }
}

/** Remembers what was handed over instead of starting another app. */
internal class RecordingHandoff(var accepts: Boolean = true) : FileHandoff {
    val shared = mutableListOf<Pair<File, String>>()
    val opened = mutableListOf<Pair<File, String>>()
    val bodies = mutableListOf<String>()

    override fun share(file: File, mime: String): Boolean {
        shared += file to mime
        bodies += file.readText()
        return accepts
    }

    override fun open(file: File, mime: String): Boolean {
        opened += file to mime
        bodies += file.readText()
        return accepts
    }

    override suspend fun sweep() = Unit
}
