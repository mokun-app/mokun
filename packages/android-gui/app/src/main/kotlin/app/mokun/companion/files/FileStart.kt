package app.mokun.companion.files

import java.io.File

/** At most the first [count] bytes. `InputStream.readNBytes` is missing below Android 13. */
internal fun File.readStart(count: Int): ByteArray = inputStream().use { input ->
    val start = ByteArray(length().coerceAtMost(count.toLong()).toInt())
    var filled = 0
    while (filled < start.size) {
        val read = input.read(start, filled, start.size - filled)
        if (read < 0) break
        filled += read
    }
    if (filled == start.size) start else start.copyOf(filled)
}
