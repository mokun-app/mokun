pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
    }
}

rootProject.name = "mokun-android"

include(":kit")

// The Android modules need an SDK to configure; the pure-JVM rules in :kit do not,
// so `:kit:test` also runs on a machine that has none.
val sdkDir: String? =
    System.getenv("ANDROID_HOME")
        ?: System.getenv("ANDROID_SDK_ROOT")
        ?: file("local.properties").takeIf { it.isFile }?.useLines { lines ->
            lines.firstOrNull { it.startsWith("sdk.dir=") }?.substringAfter("=")
        }
if (sdkDir != null && file(sdkDir).isDirectory) {
    include(":design", ":client", ":speech", ":testing", ":app")
    // Republishes the pinned voice library AAR (`speech/libs`, fetched by scripts/fetch-android-speech-lib.mjs).
    include(":sherpa")
    project(":sherpa").projectDir = file("speech/sherpa")
}
