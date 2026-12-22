package app.mokun.kit.browser

/** A point in the unit the caller works in: surface points or viewport CSS px. */
public data class Pt(val x: Double, val y: Double)

/** A size in the unit the caller works in. */
public data class Sz(val width: Double, val height: Double) {
    public companion object {
        public val Zero: Sz = Sz(0.0, 0.0)
    }
}

/** A rectangle by its top left corner and size; the right and bottom edges are outside it. */
public data class Rc(val x: Double, val y: Double, val width: Double, val height: Double) {
    public val maxX: Double get() = x + width
    public val maxY: Double get() = y + height
    public val midX: Double get() = x + width / 2
    public val midY: Double get() = y + height / 2

    public fun contains(p: Pt): Boolean = p.x >= x && p.x < maxX && p.y >= y && p.y < maxY

    public companion object {
        public val Zero: Rc = Rc(0.0, 0.0, 0.0, 0.0)
    }
}
