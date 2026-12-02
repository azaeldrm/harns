import dev.azaeldrm.harns.ssh.core.Tailnet
import java.net.InetAddress
import kotlin.test.Test
import kotlin.test.assertEquals

class TailnetTest {
  private fun ts(nif: String, ip: String) = Tailnet.isTailscaleAddress(nif, InetAddress.getByName(ip))

  @Test fun tailscaleIpv4OnATunnelCounts() = assertEquals(true, ts("tun0", "100.70.151.24"))
  @Test fun theSameRangeOnTheMobileNetworkDoesNot() = assertEquals(false, ts("rmnet_data0", "100.70.151.24"))
  @Test fun tailscaleIpv6CountsOnAnyInterface() = assertEquals(true, ts("wlan0", "fd7a:115c:a1e0::1"))
  @Test fun otherPrivateAddressesDoNot() = assertEquals(false, ts("tun0", "10.0.0.2"))
  @Test fun theEdgeOfTheRange() { assertEquals(true, ts("tun0", "100.127.255.254")); assertEquals(false, ts("tun0", "100.128.0.1")); assertEquals(false, ts("tun0", "100.63.255.255")) }
}
