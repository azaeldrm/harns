// JVM build of the vendored Termux terminal-emulator (and harns's remote TerminalSession), for tests without Android.
plugins { kotlin("jvm") version "2.2.20" }
repositories { mavenCentral() }
kotlin { jvmToolchain(17) }
sourceSets {
  main {
    java.srcDirs("../android/src/main/java/com/termux/terminal", "src/stubs/java")
  }
}
dependencies {
  testImplementation(kotlin("test"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}
tasks.test { useJUnitPlatform(); testLogging { events("passed", "skipped", "failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL } }
