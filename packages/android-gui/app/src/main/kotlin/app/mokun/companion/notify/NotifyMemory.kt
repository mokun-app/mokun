package app.mokun.companion.notify

import app.mokun.client.wire.Wire
import app.mokun.companion.offline.OfflineFiles
import app.mokun.kit.notify.NoticePlanner
import app.mokun.kit.notify.NotifyRecord
import app.mokun.kit.offline.OfflinePaths
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.withContext

/** [NotifyRecord] on disk beside the offline copy; a damaged file reads as a first start. */
class NotifyMemory(private val files: OfflineFiles, private val io: CoroutineDispatcher) {
    suspend fun load(): NotifyRecord = withContext(io) {
        val bytes = files.read(OfflinePaths.NOTIFIER) ?: return@withContext NotifyRecord()
        runCatching { Wire.json.decodeFromString(NotifyRecord.serializer(), bytes.decodeToString()) }.getOrNull()
            ?: NotifyRecord().also { files.remove(OfflinePaths.NOTIFIER) }
    }

    suspend fun save(record: NotifyRecord) {
        withContext(io) {
            val trimmed = record.copy(notified = record.notified.takeLast(NoticePlanner.REMEMBERED))
            files.write(OfflinePaths.NOTIFIER, Wire.json.encodeToString(NotifyRecord.serializer(), trimmed).toByteArray())
        }
    }
}
