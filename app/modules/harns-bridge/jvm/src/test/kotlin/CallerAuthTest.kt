import dev.azaeldrm.harns.bridge.core.*
import kotlin.test.*

class CallerAuthTest {
  private val release = "release".toByteArray()
  private val impostor = "impostor".toByteArray()

  private class Phone(var uids: Map<Int, List<String>>, var certs: Map<String, List<ByteArray>>) : Packages {
    override fun ofUid(uid: Int) = uids[uid] ?: emptyList()
    override fun signers(pkg: String) = certs[pkg] ?: emptyList()
  }
  private class Pin(override var pinned: String? = null) : PinStore

  private val phone = Phone(mapOf(10100 to listOf(HOXUS), 2000 to listOf("com.android.shell"), 10200 to listOf("com.evil")), mapOf(HOXUS to listOf(release)))

  @Test fun `nobody may call until Hoxus is allowed`() {
    val auth = CallerAuth(phone, Pin())
    assertNotNull(auth.refusal(10100, HOXUS))
    assertTrue(auth.allow())
    assertNull(auth.refusal(10100, HOXUS))
  }

  @Test fun `another app is refused, even naming itself Hoxus`() {
    val auth = CallerAuth(phone, Pin()).apply { allow() }
    assertNotNull(auth.refusal(2000, "com.android.shell"))
    assertNotNull(auth.refusal(10200, HOXUS))
    assertNotNull(auth.refusal(99999, null))
    assertNotNull(auth.refusal(10100, "com.evil"))
  }

  @Test fun `another app isn't told whether the bridge is on`() {
    val pin = Pin()
    val auth = CallerAuth(phone, pin)
    val off = auth.refusal(2000, null)
    auth.allow()
    assertEquals(off, auth.refusal(2000, null))
  }

  @Test fun `an app installed as Hoxus with another key is refused until it is allowed`() {
    val auth = CallerAuth(phone, Pin()).apply { allow() }
    phone.certs = mapOf(HOXUS to listOf(impostor))
    assertNotNull(auth.refusal(10100, HOXUS))
    auth.allow()
    assertNull(auth.refusal(10100, HOXUS))
  }

  @Test fun `an added signer is another identity`() {
    val auth = CallerAuth(phone, Pin()).apply { allow() }
    phone.certs = mapOf(HOXUS to listOf(release, impostor))
    assertNotNull(auth.refusal(10100, HOXUS))
  }

  @Test fun `revoking refuses at once`() {
    val auth = CallerAuth(phone, Pin()).apply { allow(); revoke() }
    assertNull(auth.pinned())
    assertNotNull(auth.refusal(10100, HOXUS))
  }

  @Test fun `nothing is pinned without Hoxus, and a pin never matches no certificate`() {
    phone.certs = emptyMap()
    val pin = Pin()
    assertFalse(CallerAuth(phone, pin).allow())
    assertNull(pin.pinned)
    pin.pinned = "aa"
    assertNotNull(CallerAuth(phone, pin).refusal(10100, HOXUS))
  }

  @Test fun `a fingerprint is the certificate's SHA-256 in hex, whatever the order of several`() {
    assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", fingerprint(listOf("abc".toByteArray())))
    assertEquals(fingerprint(listOf(release, impostor)), fingerprint(listOf(impostor, release)))
    assertNull(fingerprint(emptyList()))
  }
}
