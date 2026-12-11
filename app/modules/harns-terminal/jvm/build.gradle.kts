// JVM build of the vendored Termux terminal-emulator (with harns's remote TerminalSession), its renderer and harns's
// pinch steps, for tests without Android.
plugins { kotlin("jvm") version "2.2.20" }
repositories { mavenCentral() }
kotlin { jvmToolchain(17) }
sourceSets {
  main {
    java.srcDirs("../android/src/main/java/com/termux/terminal", "../android/src/main/java/dev/azaeldrm/harns/terminal/zoom",
      "src/stubs/java", "../android/src/main/java/com/termux/view")
    // of terminal-view only the renderer builds without Android
    java.exclude("TerminalView.java", "TerminalViewClient.java", "GestureAndScaleRecognizer.java", "textselection/**")
  }
}
dependencies {
  testImplementation(kotlin("test"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}
tasks.test { useJUnitPlatform(); testLogging { events("passed", "skipped", "failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL } }
