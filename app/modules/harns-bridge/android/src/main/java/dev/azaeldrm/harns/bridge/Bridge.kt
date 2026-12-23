package dev.azaeldrm.harns.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.os.SystemClock
import dev.azaeldrm.harns.bridge.core.CallerAuth
import dev.azaeldrm.harns.bridge.core.Calls
import dev.azaeldrm.harns.bridge.core.DUMP_TIMEOUTS_MS
import dev.azaeldrm.harns.bridge.core.Packages
import dev.azaeldrm.harns.bridge.core.PinStore

/** What the provider (there from the process's start) and the module (there once JS runs) share. */
internal object Bridge {
  val calls = Calls(SystemClock::elapsedRealtime)
  /** Apart from `calls`, so that nothing Hoxus asks for can be a dump. */
  val dumps = Calls(SystemClock::elapsedRealtime, DUMP_TIMEOUTS_MS)

  fun auth(ctx: Context): CallerAuth {
    val pm = ctx.packageManager
    val prefs = ctx.getSharedPreferences("harns-bridge", Context.MODE_PRIVATE)
    return CallerAuth(
      object : Packages {
        override fun ofUid(uid: Int) = pm.getPackagesForUid(uid)?.toList() ?: emptyList()
        override fun signers(pkg: String) = try {
          pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners?.map { it.toByteArray() } ?: emptyList()
        } catch (_: PackageManager.NameNotFoundException) { emptyList() }
      },
      object : PinStore {
        override var pinned: String?
          get() = prefs.getString("hoxus", null)
          // commit: Settings shows access granted or revoked only once it is
          set(v) { prefs.edit().apply { if (v == null) remove("hoxus") else putString("hoxus", v) }.commit() }
      },
    )
  }
}
