plugins {
  kotlin("jvm") version "2.2.20"
}

repositories { mavenCentral() }

kotlin { jvmToolchain(17) }

sourceSets {
  main { kotlin.srcDir("../android/src/main/java/dev/azaeldrm/harns/ssh/core") }
}

dependencies {
  implementation("org.connectbot:sshlib:2.2.51")
  testImplementation(kotlin("test"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
  useJUnitPlatform()
  // Integration tests read these; without them they're skipped.
  listOf("HC_TEST_HOST", "HARNS_TEST_SSHD").forEach { k -> System.getenv(k)?.let { environment(k, it) } }
  testLogging { events("passed", "skipped", "failed"); showStandardStreams = false; exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
