package app.mokun.client.wire

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

/**
 * How the host's JSON is read. Its shape grows ahead of the apps (store releases run at their own
 * pace), so unknown fields, kinds and phases are normal and a row the client cannot read drops itself:
 * never the list it sits in, never the picture that carries the list.
 */
public object Wire {
    public val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
    }

    /** One value of [strategy] from [element]; null when it does not read as that type. */
    public fun <T> row(strategy: DeserializationStrategy<T>, element: JsonElement?): T? =
        element?.takeUnless { it is JsonNull }?.let { runCatching { json.decodeFromJsonElement(strategy, it) }.getOrNull() }

    /** The readable rows of an array; unreadable rows are skipped, a non-array reads as empty. */
    public fun <T> rows(strategy: DeserializationStrategy<T>, element: JsonElement?): List<T> =
        (element as? JsonArray).orEmpty().mapNotNull { row(strategy, it) }

    /** Parses [text] as a JSON object; null for anything else. */
    public fun objectOf(text: String): JsonObject? = runCatching { json.parseToJsonElement(text) as? JsonObject }.getOrNull()
}

/** The text of a primitive member; null when absent, `null` or not a primitive. */
internal fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.contentOrNull

internal fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.intOrNull

internal fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.longOrNull

internal fun JsonObject.double(key: String): Double? = (this[key] as? JsonPrimitive)?.doubleOrNull

internal fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.contentOrNull?.toBooleanStrictOrNull()

internal fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

/**
 * Reads a property as [inner] and as null when it does not fit: a hint surface (a rail step shape, a
 * sub-agent record) that this build cannot read must not cost the message or frame around it.
 */
public open class LenientSerializer<T : Any>(private val inner: KSerializer<T>) : KSerializer<T?> {
    override val descriptor: SerialDescriptor = inner.descriptor

    override fun deserialize(decoder: Decoder): T? {
        val reader = decoder as? JsonDecoder ?: return null
        val element = reader.decodeJsonElement()
        if (element is JsonNull) return null
        return runCatching { reader.json.decodeFromJsonElement(inner, element) }.getOrNull()
    }

    override fun serialize(encoder: Encoder, value: T?) {
        if (value == null) encoder.encodeNull() else encoder.encodeSerializableValue(inner, value)
    }
}

/** A list whose unreadable rows are skipped; anything but an array reads as empty. */
public open class LossyListSerializer<T : Any>(private val row: KSerializer<T>) : KSerializer<List<T>> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("LossyList", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): List<T> {
        val reader = decoder as? JsonDecoder ?: throw SerializationException("Only JSON is read")
        return Wire.rows(row, reader.decodeJsonElement())
    }

    override fun serialize(encoder: Encoder, value: List<T>) {
        throw SerializationException("The wire models are read, not written")
    }
}

/** An enum read by its wire name; a name this build does not know reads as [unknown]. */
public open class WireEnumSerializer<E : Enum<E>>(
    private val values: Array<E>,
    private val unknown: E,
    private val wireName: (E) -> String,
    name: String,
) : KSerializer<E> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor(name, PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): E {
        val raw = runCatching { decoder.decodeString() }.getOrNull()
        return values.firstOrNull { wireName(it) == raw } ?: unknown
    }

    override fun serialize(encoder: Encoder, value: E): Unit = encoder.encodeString(wireName(value))
}

internal object LenientJsonObject : LenientSerializer<JsonObject>(JsonObject.serializer())

internal object LenientJsonArray : LenientSerializer<JsonArray>(JsonArray.serializer())
