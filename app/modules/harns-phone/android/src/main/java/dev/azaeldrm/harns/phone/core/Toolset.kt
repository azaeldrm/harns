package dev.azaeldrm.harns.phone.core

import java.io.File

/**
 * Where the phone's tools are and what they run with. `root` holds everything an agent on the phone sees: its home,
 * temporary folder and tools, apart from harns's own files. `native` is the app's library folder, the only place Android
 * runs programs from; its path changes with every install.
 */
class Toolset(private val root: File, private val native: File) {
  val home = File(root, "home")
  /** Short on purpose: hc keeps its sockets here, and a socket's path is limited to 107 characters. */
  private val runtime = File(root, "run")
  /** In the home folder, the part of `root` where termux-exec starts programs an agent wrote or downloaded. */
  private val tmp = File(home, ".tmp")
  private val usr = File(root, "usr")
  /** Where a person installs more agents (`npm install -g`, or a program put in its `bin`); updates of harns keep it. */
  private val own = File(home, ".local")

  val folders get() = listOf(home, runtime, tmp, File(usr, "bin"), File(own, "bin"))

  /** `hc <args>`, unable to reach the Keystore or harns's memory (cpp/jail.c), as is everything hc starts. */
  fun hc(vararg args: String): List<String> = jailed(File(native, "libhc.so").path, *args)

  /** Unpacks an archive given on stdin into `root`; jailed too, since a program outside the jail could be taken over by one in it. */
  fun tar(): List<String> = jailed("/system/bin/tar", "xf", "-", "-C", root.path)

  /** Set to "done" once the person was given their Pi (pi/give.mjs). */
  val piGiven = File(root, "pi-given")
  fun givePi(): List<String> = jailed(File(usr, "bin/node").path, File(usr, "share/harns-pi/give.mjs").path, piGiven.path)

  private fun jailed(vararg command: String) = listOf(File(native, "libjail.so").path, *command)

  /** Whether the tools were unpacked, and which of these commands a program on the phone would find. */
  fun status(commands: List<String>): Map<String, Any> = mapOf(
    "unpacked" to File(root, "version").exists(),
    "commands" to commands.filter { name -> listOf(File(home, ".local/bin"), File(usr, "bin")).any { File(it, name).exists() } },
  )

  /** The unpacked tools' version hash (`files/phone/version`), or null before the first unpack. */
  fun toolsVersion(): String? = try {
    File(root, "version").takeIf { it.isFile }?.readText()?.trim()?.takeIf { it.isNotEmpty() }
  } catch (_: Exception) { null }

  /** The installed Pi package's version from the person's `~/.local` npm prefix, or null if absent or unreadable. */
  fun piVersion(): String? = try {
    val pkg = File(own, "lib/node_modules/@earendil-works/pi-coding-agent/package.json")
    if (pkg.isFile) PhoneStats.jsonString(pkg.readText(), "version") else null
  } catch (_: Exception) { null }

  /** The links file (`usr/bin/node libnode.so` a line) as links to make: where, and to what. */
  fun links(text: String): List<Pair<File, File>> = text.lines().filter { it.isNotBlank() }.map { line ->
    val (at, library) = line.split(" ", limit = 2)
    File(root, at) to File(native, library)
  }

  /**
   * The whole environment of the phone's programs: nothing of the app's own is passed on. termux-exec is loaded into each
   * so that a script or program an agent writes can be run as `./it`, which Android otherwise refuses: it hands those to
   * the system's linker. Only those in the home folder (its DATA_DIR): hc can't start that way, being linked statically,
   * and Node would take the linker for itself.
   */
  fun environment(system: Map<String, String>): Map<String, String> = system.filterKeys { it in FROM_SYSTEM } + mapOf(
    "HOME" to home.path,
    "TMPDIR" to tmp.path,
    "XDG_RUNTIME_DIR" to runtime.path,
    "PREFIX" to usr.path,
    "PATH" to "${own.path}/bin:${usr.path}/bin:/system/bin",
    "npm_config_prefix" to own.path,
    "SHELL" to "${usr.path}/bin/bash",
    "LANG" to "C.UTF-8",
    "TERMINFO" to "${usr.path}/share/terminfo",
    "PYTHONHOME" to usr.path,
    "SSL_CERT_FILE" to "${usr.path}/etc/tls/cert.pem",
    "GIT_SSL_CAINFO" to "${usr.path}/etc/tls/cert.pem",
    "GIT_EXEC_PATH" to "${usr.path}/libexec/git-core",
    "GIT_TEMPLATE_DIR" to "${usr.path}/share/git-core/templates",
    "GIT_CONFIG_NOSYSTEM" to "1",
    "LD_PRELOAD" to "${native.path}/libtermuxexec.so",
    "TERMUX__PREFIX" to usr.path,
    "TERMUX__ROOTFS" to root.path,
    "TERMUX_APP__DATA_DIR" to home.path,
  )

  private companion object {
    /** What Android's own programs need of the environment every app starts with. */
    val FROM_SYSTEM = setOf("ANDROID_ROOT", "ANDROID_DATA", "ANDROID_ART_ROOT", "ANDROID_I18N_ROOT", "ANDROID_TZDATA_ROOT", "BOOTCLASSPATH")
  }
}
