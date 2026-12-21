package app.mokun.kit.contracts

import app.mokun.kit.contractJson
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals

class UiLocaleTest {
    private val table = contractJson("ui-locale").jsonObject

    @Test
    fun headerAndLocalesAreTheTable() {
        assertEquals(table.getValue("header").jsonPrimitive.content, UiLocale.HEADER)
        assertEquals(table.getValue("baseLocale").jsonPrimitive.content, UiLocale.BASE_LOCALE)
        assertEquals(table.getValue("locales").jsonArray.map { it.jsonPrimitive.content }, UiLocale.locales)
    }

    @Test
    fun tagsResolveAsTheDescriptionSays() {
        for (tag in listOf("zh-Hans", "zh-CN", "zh-SG", "zh", "zh_Hans_CN")) {
            assertEquals("zh-Hans", UiLocale.resolve(tag), tag)
        }
        for (tag in listOf("zh-Hant", "zh-TW", "zh-HK", "zh-MO", "xx", "", null)) {
            assertEquals("en", UiLocale.resolve(tag), tag.toString())
        }
        assertEquals("de", UiLocale.resolve("de-AT"))
        assertEquals("ja", UiLocale.resolve("JA"))
    }
}
