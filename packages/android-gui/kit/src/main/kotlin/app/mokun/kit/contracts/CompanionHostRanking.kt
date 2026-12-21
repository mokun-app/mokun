package app.mokun.kit.contracts

/**
 * Order of the companion's pairing addresses: the default-route address first, then the other
 * private LAN addresses, then the rest (VPN, tailnet). Loopback, link-local, unspecified addresses and
 * duplicates are dropped. The pairing QR carries entry one.
 */
public object CompanionHostRanking {
    public enum class Label { LAN, NETWORK }

    public data class Entry(val label: Label, val address: String)

    public fun rank(addresses: List<String>, primary: String?): List<Entry> {
        val seen = mutableSetOf<String>()
        val usable = addresses.filter { address ->
            !address.startsWith("127.") && !address.startsWith("169.254.") && address != "0.0.0.0" && seen.add(address)
        }
        val head = usable.filter { it == primary }
        val lan = usable.filter { it != primary && isPrivateLanAddress(it) }
        val other = usable.filter { it != primary && !isPrivateLanAddress(it) }
        return (head + lan + other).map { Entry(if (isPrivateLanAddress(it)) Label.LAN else Label.NETWORK, it) }
    }

    public fun isPrivateLanAddress(address: String): Boolean {
        if (address.startsWith("192.168.") || address.startsWith("10.")) return true
        val parts = address.split(".")
        if (parts.size < 2 || parts[0] != "172") return false
        val second = parts[1].toIntOrNull() ?: return false
        return second in 16..31
    }
}
