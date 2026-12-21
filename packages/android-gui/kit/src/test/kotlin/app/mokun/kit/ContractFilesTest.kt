package app.mokun.kit

import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertTrue

class ContractFilesTest {
    @Test
    fun readsTheSharedPaletteContract() {
        assertTrue("roles" in contractJson("palette").jsonObject)
    }

    @Test
    fun readsAnIosFixture() {
        assertTrue(fixtureJson("state").jsonObject.isNotEmpty())
    }
}
