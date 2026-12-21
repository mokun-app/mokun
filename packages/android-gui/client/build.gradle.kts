plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "app.mokun.client"
    compileSdk = 37
    defaultConfig {
        minSdk = 31
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions.unitTests.all {
        it.useJUnitPlatform()
        it.systemProperty("mokun.contracts", rootProject.projectDir.resolve("../../contracts").canonicalPath)
        it.systemProperty("mokun.fixtures", rootProject.projectDir.resolve("../ios-gui/Fixtures").canonicalPath)
        it.inputs.dir(rootProject.projectDir.resolve("../../contracts")).withPropertyName("contracts")
        it.inputs.dir(rootProject.projectDir.resolve("../ios-gui/Fixtures")).withPropertyName("fixtures")
    }
}

kotlin {
    jvmToolchain(25)
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
    explicitApi()
}

dependencies {
    api(project(":kit"))
    api(libs.kotlinx.coroutines.core)
    api(libs.okhttp)
    api(libs.androidx.datastore.preferences)

    testImplementation(project(":testing"))
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.kotlin.test.junit5)
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.platform.launcher)

    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.ext.junit)
}
