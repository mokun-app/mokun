package app.mokun.kit.link

/** An IPv4 address read like `inet_aton`: one to four parts, decimal, `0x` hex or leading-0 octal. */
internal fun parseIpv4(host: String): Long? {
    val parts = host.split('.')
    if (parts.size !in 1..4) return null
    val values = parts.map { number(it) ?: return null }
    val head = values.dropLast(1)
    if (head.any { it > 255 }) return null
    val tailBytes = 5 - parts.size
    if (values.last() >= 1L shl (8 * tailBytes)) return null
    return head.fold(0L) { acc, byte -> acc shl 8 or byte } shl (8 * tailBytes) or values.last()
}

private fun number(text: String): Long? {
    if (text.isEmpty()) return null
    val (digits, radix) = when {
        text.length > 2 && (text.startsWith("0x") || text.startsWith("0X")) -> text.substring(2) to 16
        text.length > 1 && text.startsWith("0") -> text.substring(1) to 8
        else -> text to 10
    }
    if (digits.isEmpty() || digits.any { Character.digit(it, radix) < 0 || it.code > 127 }) return null
    return digits.toBigIntegerOrNull(radix)?.takeIf { it.bitLength() <= 32 }?.toLong()
}

/** An IPv6 address as `inet_pton` reads it: sixteen bytes, or null. */
internal fun parseIpv6(host: String): IntArray? {
    if (host.isEmpty() || host.count { it == ':' } < 2) return null
    val halves = host.split("::")
    if (halves.size > 2) return null
    val head = groups(halves[0]) ?: return null
    val tail = if (halves.size == 2) groups(halves[1]) ?: return null else emptyList()
    if (halves.size == 2) {
        if (head.size + tail.size > 7) return null
    } else if (head.size != 8) {
        return null
    }
    if (halves.size == 2 && halves[0].endsWith(".")) return null
    val words = head + List(8 - head.size - tail.size) { 0 } + tail
    return IntArray(16) { (words[it / 2] shr (if (it % 2 == 0) 8 else 0)) and 0xff }
}

private fun groups(text: String): List<Int>? {
    if (text.isEmpty()) return emptyList()
    val pieces = text.split(':')
    val words = ArrayList<Int>()
    for ((index, piece) in pieces.withIndex()) {
        if (piece.contains('.')) {
            if (index != pieces.lastIndex) return null
            val octets = piece.split('.')
            if (octets.size != 4) return null
            val bytes = octets.map { o ->
                o.takeIf { it.isNotEmpty() && it.length <= 3 && it.all { c -> c in '0'..'9' } }?.toIntOrNull()
                    ?.takeIf { it <= 255 } ?: return null
            }
            words += (bytes[0] shl 8) or bytes[1]
            words += (bytes[2] shl 8) or bytes[3]
        } else {
            if (piece.isEmpty() || piece.length > 4 || piece.any { Character.digit(it, 16) < 0 || it.code > 127 }) return null
            words += piece.toInt(16)
        }
    }
    return words
}
