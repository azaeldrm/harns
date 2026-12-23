package dev.azaeldrm.harns.phone.core

import java.io.File
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS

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

  /**
   * Gives the person the Pi this build brings, once, as `npm install -g` would have installed it: from then on it's theirs
   * to update (`pi update`), pin or remove, so one that's there is never replaced and one they removed doesn't come back.
   * `unpack` puts the package's files in the folder it's given. The move is what counts: cut short before it, it's done again.
   */
  fun givePi(unpack: (File) -> Unit) {
    val given = File(root, "pi-given")
    if (given.exists()) return
    val folder = File(own, "lib/node_modules/$PI")
    val command = File(own, "bin/pi").toPath()
    val target = File("../lib/node_modules/$PI/dist/bundle/cli.js").toPath()
    val ours = Files.isSymbolicLink(command) && Files.readSymbolicLink(command) == target
    val incoming = File(root, "pi")
    incoming.deleteRecursively()
    if (!folder.exists() && (ours || !Files.exists(command, NOFOLLOW_LINKS))) {
      incoming.mkdirs()
      unpack(incoming)
      folder.parentFile?.mkdirs()
      if (!ours) Files.createSymbolicLink(command, target)
      Files.move(incoming.toPath(), folder.toPath())
    }
    given.createNewFile()
  }

  /** `hc <args>`, unable to reach the Keystore or harns's memory (cpp/jail.c), as is everything hc starts. */
  fun hc(vararg args: String): List<String> = listOf(File(native, "libjail.so").path, File(native, "libhc.so").path, *args)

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
    const val PI = "@earendil-works/pi-coding-agent"
    /** What Android's own programs need of the environment every app starts with. */
    val FROM_SYSTEM = setOf("ANDROID_ROOT", "ANDROID_DATA", "ANDROID_ART_ROOT", "ANDROID_I18N_ROOT", "ANDROID_TZDATA_ROOT", "BOOTCLASSPATH")
  }
}
