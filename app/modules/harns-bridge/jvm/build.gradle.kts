plugins {
  kotlin("jvm") version "2.2.20"
}

repositories { mavenCentral() }

kotlin { jvmToolchain(17) }

sourceSets {
  main { kotlin.srcDir("../android/src/main/java/dev/azaeldrm/harns/bridge/core") }
}

dependencies {
  testImplementation(kotlin("test"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
  useJUnitPlatform()
  testLogging { events("passed", "skipped", "failed"); showStandardStreams = false; exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
