package com.trilead.ssh2.channel

import com.trilead.ssh2.ConnectionInfo
import com.trilead.ssh2.ServerHostKeyVerifier
import com.trilead.ssh2.packets.Packets
import com.trilead.ssh2.transport.ITransportConnection
import com.trilead.ssh2.transport.MessageHandler
import java.io.IOException
import java.nio.ByteBuffer
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** harns's copies of sshlib's Channel and ChannelManager (../../NOTICE): the version they came from, and their window. */
class SshlibCopyTest {
  private val window = Channel.CHANNEL_BUFFER_SIZE
  private val packet = 32 * 1024

  /** Records what the channel sends instead of putting it on a connection. */
  private class Wire : ITransportConnection {
    val adjusts = mutableListOf<Int>()
    override fun sendMessage(msg: ByteArray) {
      if (msg[0].toInt() == Packets.SSH_MSG_CHANNEL_WINDOW_ADJUST) adjusts += ByteBuffer.wrap(msg, 5, 4).int
    }
    override fun sendAsynchronousMessage(msg: ByteArray) = sendMessage(msg)
    override fun registerMessageHandler(mh: MessageHandler?, low: Int, high: Int) {}
    override fun getPacketOverheadEstimate() = 64
    override fun getConnectionInfo(kexNumber: Int) = ConnectionInfo()
    override fun getSessionIdentifier() = ByteArray(32)
    override fun getHostname() = "test"
    override fun getPort() = 22
    override fun getServerHostKeyVerifier(): ServerHostKeyVerifier? = null
  }

  private val wire = Wire()
  private val manager = ChannelManager(wire)
  private val channel = Channel(manager).also { c ->
    val add = ChannelManager::class.java.getDeclaredMethod("addChannel", Channel::class.java).apply { isAccessible = true }
    c.localID = add.invoke(manager, c) as Int
    c.remoteID = 0
    c.state = Channel.STATE_OPEN
  }

  private fun receive(bytes: ByteArray) {
    val msg = ByteBuffer.allocate(9 + bytes.size).put(Packets.SSH_MSG_CHANNEL_DATA.toByte()).putInt(channel.localID).putInt(bytes.size).put(bytes).array()
    manager.msgChannelData(msg, msg.size)
  }

  @Test fun theCopiesComeFromTheSshlibInUse() {
    assertEquals("2.2.51", System.getProperty("sshlib.version"),
      "sshlib changed: compare Channel.java and ChannelManager.java (android/src/main/java/com/trilead/ssh2/channel) with the " +
        "new version's, carry its changes over keeping the one in NOTICE, check sshlib.gradle's dependency list, then update this version")
  }

  @Test fun theWindowIsReopenedOnceHalfIsReadAndNoByteIsLost() {
    val buf = ByteArray(65536)
    var sent = 0L
    var read = 0L
    repeat(4 * window / packet) { i ->
      receive(ByteArray(packet) { (i + it).toByte() })
      sent += packet
      val n = manager.getChannelData(channel, false, buf, 0, buf.size)
      assertContentEquals(ByteArray(packet) { (i + it).toByte() }, buf.copyOf(n))
      read += n
    }
    assertEquals(sent, read)
    // each one reopens a little over half the window: a few messages for the whole transfer, never one per read
    assertEquals(7, wire.adjusts.size)
    wire.adjusts.forEach { assertEquals(window / 2 + packet, it) }
  }

  @Test fun aFullWindowIsHeldThenReadInOrder() {
    val all = ByteArray(window) { (it * 31 shr 8).toByte() }
    for (i in 0 until window step packet) receive(all.copyOfRange(i, i + packet))
    assertFailsWith<IOException> { receive(ByteArray(1)) }
    val got = ByteArray(window)
    var at = 0
    while (at < window) at += manager.getChannelData(channel, false, got, at, minOf(65536, window - at))
    assertContentEquals(all, got)
    // what the machine may send again is what harns has room for, at least half a window
    assertEquals(channel.localWindow, wire.adjusts.sum())
    assertTrue(channel.localWindow in window / 2..window, "${channel.localWindow}")
  }
}
