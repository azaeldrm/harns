plugins {
  kotlin("jvm") version "2.2.20"
}

repositories { mavenCentral() }

kotlin { jvmToolchain(17) }

// The files with no Android in them: the model pins, scoped TLS trust, the zip reader, what Settings shows, WAV reading, speech edges and levels, the thread count, the model session.
val pure = listOf("ModelPin.kt", "EncoderPin.kt", "CohereNpu.kt", "ModelTls.kt", "Zip.kt", "Shown.kt", "Wav.kt", "Speech.kt", "Threads.kt", "Session.kt")

sourceSets {
  main { kotlin { srcDir("../android/src/main/java/dev/azaeldrm/harns/voice"); include(pure) } }
  test { kotlin.srcDir("../android/src/test/java") }
}

dependencies {
  testImplementation("junit:junit:4.13.2")
}

tasks.test {
  testLogging { events("passed", "skipped", "failed"); showStandardStreams = false; exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
