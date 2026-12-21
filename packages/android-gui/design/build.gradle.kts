plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "app.mokun.design"
    compileSdk = 37
    defaultConfig { minSdk = 31 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions.unitTests.all { it.useJUnitPlatform() }
}

kotlin {
    jvmToolchain(25)
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

// The faces and their licences come straight from the one font folder the Tauri client uses;
// Android resource names allow no hyphens, so the staged copies are renamed.
val fontsSource = rootProject.projectDir.resolve("../../apps/tauri-gui/src/ui/theme/fonts").canonicalFile

abstract class StageFonts : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val source: DirectoryProperty

    @get:OutputDirectory
    abstract val resDir: DirectoryProperty

    @get:OutputDirectory
    abstract val assetsDir: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun stage() {
        files.sync {
            from(source) {
                include("texgyrepagella-*.otf", "Phosphor.ttf")
                rename { it.lowercase().replace('-', '_') }
            }
            into(resDir.dir("font"))
        }
        files.sync {
            from(source) { include("GUST-FONT-LICENSE.txt", "LPPL-1.3c.txt", "NOTICE.txt") }
            into(assetsDir.dir("licenses"))
        }
    }
}

val stageFonts = tasks.register<StageFonts>("stageFonts") {
    source.set(fontsSource)
    resDir.set(layout.buildDirectory.dir("generated/mokun-fonts/res"))
    assetsDir.set(layout.buildDirectory.dir("generated/mokun-fonts/assets"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(stageFonts, StageFonts::resDir)
        variant.sources.assets?.addGeneratedSourceDirectory(stageFonts, StageFonts::assetsDir)
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    api(libs.androidx.compose.ui)
    api(libs.androidx.compose.foundation)
    api(libs.androidx.compose.material3)
    implementation(libs.androidx.activity.compose)
    testImplementation(libs.kotlin.test.junit5)
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.platform.launcher)
}
