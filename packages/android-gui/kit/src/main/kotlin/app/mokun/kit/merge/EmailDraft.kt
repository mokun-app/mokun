package app.mokun.kit.merge

import app.mokun.kit.markdown.trimSpacesAndBreaks

/** The editable content of an e-mail draft: what `updateEmailDraft` sends. */
public data class EmailDraftFields(
    val to: List<String> = emptyList(),
    val cc: List<String> = emptyList(),
    val bcc: List<String> = emptyList(),
    val subject: String = "",
    val body: String = "",
) {
    public companion object {
        /**
         * Addresses typed into a recipient row: split on "," / ";" outside quotes and `<...>`, trimmed,
         * empties dropped. A backslash escapes the next character inside quotes; a quote that never closes
         * is read as a plain character so it cannot swallow the rest of the row.
         */
        public fun recipients(text: String): List<String> {
            val parts = split(text, honoringQuotes = true) ?: split(text, honoringQuotes = false) ?: emptyList()
            return parts.map { it.trimSpacesAndBreaks() }.filter { it.isNotEmpty() }
        }

        /** Null when [honoringQuotes] and a quote is left open. */
        private fun split(text: String, honoringQuotes: Boolean): List<String>? {
            val parts = ArrayList<String>()
            val current = StringBuilder()
            var quoted = false
            var angle = false
            var escaped = false
            for (char in text) {
                if (escaped) {
                    escaped = false
                    current.append(char)
                    continue
                }
                if (honoringQuotes && quoted && char == '\\') {
                    escaped = true
                } else if (honoringQuotes && char == '"') {
                    quoted = !quoted
                } else if (!quoted && char == '<') {
                    angle = true
                } else if (!quoted && char == '>') {
                    angle = false
                }
                if (!quoted && !angle && (char == ',' || char == ';')) {
                    parts.add(current.toString())
                    current.setLength(0)
                } else {
                    current.append(char)
                }
            }
            if (quoted) return null
            parts.add(current.toString())
            return parts
        }

        /** The text a recipient row shows for a stored list; a display name holding a separator is quoted. */
        public fun recipientText(addresses: List<String>): String = addresses.joinToString(", ", transform = ::quotingDisplayName)

        private fun quotingDisplayName(address: String): String {
            if (recipients(address).size <= 1) return address
            val open = address.lastIndexOf('<')
            if (open < 0) return address
            val name = address.substring(0, open).trimSpacesAndBreaks()
            if (name.isEmpty() || name.startsWith("\"")) return address
            val escaped = name.replace("\\", "\\\\").replace("\"", "\\\"")
            return "\"$escaped\" " + address.substring(open)
        }
    }
}

/** The runtime's answer to one `updateEmailDraft`. */
public data class EmailDraftSaveResult(val success: Boolean, val reason: String? = null, val mailtoUrl: String? = null)

/** `presentation.emailDraft` on the `draft_email` tool row. */
public data class EmailDraftPresentation(
    val to: List<String>,
    val cc: List<String>,
    val bcc: List<String>,
    val subject: String,
    val body: String,
    val mailtoUrl: String,
) {
    val fields: EmailDraftFields get() = EmailDraftFields(to, cc, bcc, subject, body)
}

/**
 * Local, editable copy of one `presentation.emailDraft`. Seeded once per message; later runtime upserts only
 * replace it while it has no unsaved edits, so typing is never clobbered. The debounce timer and a save
 * running in the background belong to the caller: this holds the rules, [flush] saves synchronously.
 */
public class EmailDraftModel(seed: EmailDraftPresentation) {
    public var toText: String = EmailDraftFields.recipientText(seed.to)
    public var ccText: String = EmailDraftFields.recipientText(seed.cc)
    public var bccText: String = EmailDraftFields.recipientText(seed.bcc)
    public var subject: String = seed.subject
    public var body: String = seed.body

    /** Last `mailto:` URL the runtime built for the saved fields. */
    public var mailtoUrl: String = seed.mailtoUrl
        private set

    /** Why the last save failed; empty when the runtime gave no reason. Null when nothing failed. */
    public var failure: String? = null

    private var lastSaved: EmailDraftFields = seed.fields

    /** What the rows currently say, as the wire fields. */
    public val fields: EmailDraftFields
        get() = EmailDraftFields(
            EmailDraftFields.recipients(toText),
            EmailDraftFields.recipients(ccText),
            EmailDraftFields.recipients(bccText),
            subject,
            body,
        )

    public val hasUnsavedEdits: Boolean get() = fields != lastSaved

    /** A runtime upsert of the same message: replace the local copy only when nothing local is unsaved. */
    public fun adopt(incoming: EmailDraftPresentation) {
        if (hasUnsavedEdits || incoming.fields == lastSaved) return
        toText = EmailDraftFields.recipientText(incoming.to)
        ccText = EmailDraftFields.recipientText(incoming.cc)
        bccText = EmailDraftFields.recipientText(incoming.bcc)
        subject = incoming.subject
        body = incoming.body
        mailtoUrl = incoming.mailtoUrl
        lastSaved = incoming.fields
        failure = null
    }

    /** Saves everything pending; true when the runtime holds the current fields (so [mailtoUrl] is current). */
    public fun flush(saver: (EmailDraftFields) -> EmailDraftSaveResult): Boolean {
        while (hasUnsavedEdits) {
            val snapshot = fields
            val result = saver(snapshot)
            if (result.success) {
                lastSaved = snapshot
                result.mailtoUrl?.takeIf { it.isNotEmpty() }?.let { mailtoUrl = it }
                failure = null
            } else {
                failure = result.reason.orEmpty()
            }
            if (failure != null) return false
        }
        return true
    }
}
