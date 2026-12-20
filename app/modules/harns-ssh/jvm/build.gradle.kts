plugins {
  kotlin("jvm") version "2.2.20"
}

repositories { mavenCentral() }

apply(from = "../android/sshlib.gradle")

kotlin { jvmToolchain(17) }

sourceSets {
  main {
    kotlin.srcDir("../android/src/main/java/dev/azaeldrm/harns/ssh/core")
    java.srcDir("../android/src/main/java/com")
  }
}

dependencies {
  testImplementation(kotlin("test"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
  useJUnitPlatform()
  systemProperty("sshlib.version", project.extra["sshlibVersion"]!!)
  // Integration tests read these; without them they're skipped.
  listOf("HC_TEST_HOST", "HARNS_TEST_SSHD").forEach { k -> System.getenv(k)?.let { environment(k, it) } }
  testLogging { events("passed", "skipped", "failed"); showStandardStreams = false; exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
