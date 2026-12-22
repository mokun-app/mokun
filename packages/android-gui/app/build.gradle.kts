plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "app.mokun.companion"
    compileSdk = 37

    defaultConfig {
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        applicationId = "app.mokun.companion"
        minSdk = 31
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        // arm64 for phones, x86_64 for the emulator; no 32-bit ABIs.
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        // The release's code under the debug key, to try on a phone before there is a store release. It must be
        // removed before the store version can be installed: Android refuses an update under another key.
        create("preview") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            versionNameSuffix = "-preview"
            matchingFallbacks += "release"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true }
    androidResources { generateLocaleConfig = false }
    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all { it.useJUnitPlatform() }
    }
}

// The two method tables and the protocol number are rules of `contracts/`; the app reads the files at run
// time instead of keeping a copy.
abstract class StageContracts : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val source: DirectoryProperty

    @get:OutputDirectory
    abstract val assetsDir: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun stage() {
        files.sync {
            from(source) {
                include("ipc-session-scoped-methods.json", "ipc-control-lane-methods.json", "companion-protocol-version.json")
            }
            into(assetsDir.dir("contracts"))
        }
    }
}

val stageContracts = tasks.register<StageContracts>("stageContracts") {
    source.set(rootProject.projectDir.resolve("../../contracts").canonicalFile)
    assetsDir.set(layout.buildDirectory.dir("generated/mokun-contracts/assets"))
}

// KaTeX and Mermaid for the transcript's formulas and diagrams, from the npm packages the iPhone bundle takes
// (`scripts/bundle-web-preview-assets.sh`). Without them nothing is staged and the source text is shown.
abstract class StageTranscriptAssets : DefaultTask() {
    @get:Optional
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val katex: DirectoryProperty

    @get:Optional
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val mermaid: DirectoryProperty

    @get:OutputDirectory
    abstract val assetsDir: DirectoryProperty

    @TaskAction
    fun stage() {
        val out = assetsDir.get().asFile.resolve("web").also { it.deleteRecursively(); it.mkdirs() }
        val licenses = assetsDir.get().asFile.resolve("licenses").also { it.mkdirs() }
        katex.orNull?.asFile?.let { dir ->
            dir.resolve("dist/katex.min.js").copyTo(out.resolve("katex.min.js"))
            // The sheet keeps only the woff2 faces and asks for them next to itself, as the iPhone's does.
            val css = dir.resolve("dist/katex.min.css").readText()
                .replace(Regex(",url\\(fonts/[^)]*\\) format\\(\"(woff|truetype)\"\\)"), "")
                .replace("url(fonts/", "url(")
            out.resolve("katex.min.css").writeText(css)
            dir.resolve("dist/fonts").listFiles { f -> f.extension == "woff2" }?.forEach { it.copyTo(out.resolve(it.name)) }
            dir.resolve("LICENSE").takeIf { it.exists() }?.copyTo(licenses.resolve("katex-LICENSE.txt"), overwrite = true)
        }
        mermaid.orNull?.asFile?.let { dir ->
            dir.resolve("dist/mermaid.min.js").copyTo(out.resolve("mermaid.min.js"))
            dir.resolve("LICENSE").takeIf { it.exists() }?.copyTo(licenses.resolve("mermaid-LICENSE.txt"), overwrite = true)
        }
    }
}

val repoRoot = rootProject.projectDir.resolve("../..").canonicalFile

val stageTranscriptAssets = tasks.register<StageTranscriptAssets>("stageTranscriptAssets") {
    repoRoot.resolve("node_modules/katex").takeIf { it.resolve("dist/katex.min.js").exists() }?.let { katex.set(it) }
    repoRoot.resolve("node_modules/mermaid").takeIf { it.resolve("dist/mermaid.min.js").exists() }?.let { mermaid.set(it) }
    assetsDir.set(layout.buildDirectory.dir("generated/mokun-transcript/assets"))
}

// The open-source list the settings show: every library the release build ships, one line each.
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

// The voice library comes as a pinned AAR (`speech/sherpa-pin.json`) and carries ONNX Runtime inside its native code,
// so neither shows up as a dependency of its own.
@Suppress("UNCHECKED_CAST")
val sherpaPin = groovy.json.JsonSlurper().parse(rootProject.projectDir.resolve("speech/sherpa-pin.json")) as Map<String, Any>

@Suppress("UNCHECKED_CAST")
val onnxRuntimePin = sherpaPin.getValue("onnxRuntime") as Map<String, String>

val writeNotices = tasks.register<WriteNotices>("writeNotices") {
    libraries.set(
        provider {
            configurations.getByName("releaseRuntimeClasspath").incoming.resolutionResult.allComponents
                .mapNotNull { it.moduleVersion }
                .map { "${it.group}:${it.name}:${it.version}" }
                .filterNot { it.endsWith(":sherpa:unspecified") }
                .plus("com.k2fsa.sherpa.onnx:sherpa-onnx:${sherpaPin["version"]} (${sherpaPin["license"]})")
                .plus("com.microsoft.onnxruntime:onnxruntime:${onnxRuntimePin["version"]} (${onnxRuntimePin["license"]}, inside sherpa-onnx)")
                .distinct()
        },
    )
    assetsDir.set(layout.buildDirectory.dir("generated/mokun-notices/assets"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(stageContracts, StageContracts::assetsDir)
        variant.sources.assets?.addGeneratedSourceDirectory(stageTranscriptAssets, StageTranscriptAssets::assetsDir)
        variant.sources.assets?.addGeneratedSourceDirectory(writeNotices, WriteNotices::assetsDir)
    }
}

kotlin {
    jvmToolchain(25)
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation(project(":design"))
    implementation(project(":client"))
    implementation(project(":speech"))
    implementation(project(":kit"))
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.work.runtime)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.viewmodel.navigation3)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation3.runtime)
    implementation(libs.androidx.navigation3.ui)
    implementation(libs.androidx.adaptive)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.zxing.core)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.browser)
    implementation(libs.commonmark)
    implementation(libs.commonmark.strikethrough)
    testImplementation(libs.kotlin.test.junit5)
    testImplementation(libs.junit.jupiter)
    testImplementation(project(":testing"))
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.turbine)
    testImplementation(libs.robolectric)
    testImplementation(libs.junit.vintage)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    testRuntimeOnly(libs.junit.platform.launcher)
}
