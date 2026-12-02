package dev.azaeldrm.harns.ssh.core

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.NetworkInterface

/**
 * Whether Tailscale is on on this phone: its VPN puts an interface up with a Tailscale address. No permission is
 * needed and no other app is asked (as Ovis's Tailnet.java does). A carrier's network uses 100.64.0.0/10 too (shared
 * address space), so an IPv4 there only counts on a tunnel interface; Tailscale's own IPv6 range counts anywhere.
 */
object Tailnet {
  fun isTailscaleAddress(interfaceName: String, address: InetAddress): Boolean {
    val b = address.address
    return when (address) {
      is Inet6Address -> b.size == 16 && (b[0].toInt() and 0xff) == 0xfd && (b[1].toInt() and 0xff) == 0x7a &&
        (b[2].toInt() and 0xff) == 0x11 && (b[3].toInt() and 0xff) == 0x5c && (b[4].toInt() and 0xff) == 0xa1 && (b[5].toInt() and 0xff) == 0xe0
      is Inet4Address -> interfaceName.startsWith("tun") && (b[0].toInt() and 0xff) == 100 && ((b[1].toInt() and 0xff) and 0xc0) == 64
      else -> false
    }
  }

  fun isUp(): Boolean = try {
    NetworkInterface.getNetworkInterfaces()?.toList().orEmpty().any { nif ->
      nif.isUp && nif.inetAddresses.toList().any { isTailscaleAddress(nif.name, it) }
    }
  } catch (_: Exception) { false }
}
