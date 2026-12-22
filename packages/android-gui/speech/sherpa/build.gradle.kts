// Republishes the pinned sherpa-onnx AAR so :speech can depend on it: a library module cannot take a local
// AAR as a file dependency, but it can take a project whose only artifact is that file.
val aar = layout.projectDirectory.file("../libs/sherpa-onnx.aar").asFile

if (!aar.isFile) {
    throw GradleException(
        "The on-device voice library is missing: ${aar.path}\n" +
            "Run `node scripts/fetch-android-speech-lib.mjs` from the repository root (it downloads and verifies it).",
    )
}

configurations.maybeCreate("default")
artifacts.add("default", aar)
