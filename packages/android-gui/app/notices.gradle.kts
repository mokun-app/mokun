// The open-source list the About page shows: every library the release build ships, one line each, written
// into `build/generated/mokun-notices/assets/notices/third-party.txt`. Apply from app/build.gradle.kts with
// `apply(from = "notices.gradle.kts")` and add that directory as an assets source.

abstract class WriteNotices : DefaultTask() {
    @get:Input
    abstract val libraries: ListProperty<String>

    @get:OutputDirectory
    abstract val assetsDir: DirectoryProperty

    @TaskAction
    fun write() {
        val dir = assetsDir.get().asFile.resolve("notices").also { it.deleteRecursively(); it.mkdirs() }
        val text = buildString {
            appendLine("Mokun Companion uses these open-source libraries.")
            appendLine()
            libraries.get().sorted().forEach { appendLine(it) }
        }
        dir.resolve("third-party.txt").writeText(text)
    }
}

val writeNotices = tasks.register<WriteNotices>("writeNotices") {
    libraries.set(
        provider {
            configurations.getByName("releaseRuntimeClasspath").incoming.resolutionResult.allComponents
                .mapNotNull { it.moduleVersion }
                .map { "${it.group}:${it.name}:${it.version}" }
                .distinct()
        },
    )
    assetsDir.set(layout.buildDirectory.dir("generated/mokun-notices/assets"))
}

// The merge step reads the directory the task fills; the app's build file adds that directory as an assets
// source (`variant.sources.assets?.addStaticSourceDirectory(...)`), which a script plugin cannot name.
tasks.configureEach {
    if (name.startsWith("merge") && name.endsWith("Assets")) dependsOn(writeNotices)
}
