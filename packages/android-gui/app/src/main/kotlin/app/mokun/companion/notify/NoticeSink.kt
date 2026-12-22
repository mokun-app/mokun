package app.mokun.companion.notify

import app.mokun.kit.notify.Notice

/** Where planned notices go; the system's notification service in the app, a list in a test. */
interface NoticeSink {
    /** Posts [notice]; [hidden] says its content must not appear anywhere (an incognito chat): kind and app name only. */
    fun post(notice: Notice, hidden: Boolean)

    /** Withdraws the notifications with these ids. */
    fun cancel(ids: Collection<String>)
}
