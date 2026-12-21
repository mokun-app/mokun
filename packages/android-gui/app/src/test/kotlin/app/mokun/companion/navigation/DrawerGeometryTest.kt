package app.mokun.companion.navigation

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DrawerGeometryTest {
    private val container = 1000f
    private val travel = 12f

    @Test
    fun `the drawer is a little under the container and the card parallaxes it`() {
        assertEquals(840f, DrawerGeometry.width(container), 0.001f)
        assertEquals(-210f, DrawerGeometry.drawerOffset(0f, 840f), 0.001f)
        assertEquals(0f, DrawerGeometry.drawerOffset(1f, 840f), 0.001f)
    }

    @Test
    fun `a drag opens the drawer only from the left zone and only when mostly horizontal`() {
        assertTrue(DrawerGeometry.opens(startX = 100f, dx = 40f, dy = 5f, container = container, minimumTravel = travel))
        assertFalse(DrawerGeometry.opens(startX = 600f, dx = 40f, dy = 5f, container = container, minimumTravel = travel))
        assertFalse(DrawerGeometry.opens(startX = 100f, dx = 40f, dy = 40f, container = container, minimumTravel = travel))
        assertFalse(DrawerGeometry.opens(startX = 100f, dx = 8f, dy = 0f, container = container, minimumTravel = travel))
    }

    @Test
    fun `a leftward drag closes an open drawer`() {
        assertTrue(DrawerGeometry.closes(dx = -30f, dy = 3f, minimumTravel = travel))
        assertFalse(DrawerGeometry.closes(dx = 30f, dy = 3f, minimumTravel = travel))
    }

    @Test
    fun `a fling decides the settle even before half the width`() {
        assertTrue(DrawerGeometry.settlesOpen(open = false, predictedTravel = 500f, width = 840f))
        assertFalse(DrawerGeometry.settlesOpen(open = false, predictedTravel = 200f, width = 840f))
        assertFalse(DrawerGeometry.settlesOpen(open = true, predictedTravel = -500f, width = 840f))
        assertTrue(DrawerGeometry.settlesOpen(open = true, predictedTravel = -100f, width = 840f))
    }

    @Test
    fun `progress follows the finger and stays inside zero and one`() {
        assertEquals(0.5f, DrawerGeometry.progress(open = false, drag = 420f, width = 840f), 0.001f)
        assertEquals(1f, DrawerGeometry.progress(open = false, drag = 5000f, width = 840f), 0.001f)
        assertEquals(0f, DrawerGeometry.progress(open = true, drag = -5000f, width = 840f), 0.001f)
    }
}
