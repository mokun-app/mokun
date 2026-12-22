plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    jvmToolchain(25)
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        // The toolchain is newer than what a phone runs: a list call must not bind to a member Android lacks.
        freeCompilerArgs.add("-Xjdk-release=17")
    }
}

dependencies {
    api(libs.kotlinx.serialization.json)
    testImplementation(libs.kotlin.test.junit5)
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.platform.launcher)
}

// The repo's shared rule tables and the iPhone fixtures are what the tests read.
val repoRoot = rootProject.projectDir.resolve("../..").canonicalFile
val contractsDir = repoRoot.resolve("contracts")
val fixturesDir = repoRoot.resolve("packages/ios-gui/Fixtures")

tasks.test {
    useJUnitPlatform()
    inputs.dir(contractsDir).withPropertyName("contracts")
    inputs.dir(fixturesDir).withPropertyName("fixtures")
    systemProperty("mokun.contracts", contractsDir.path)
    systemProperty("mokun.fixtures", fixturesDir.path)
}
