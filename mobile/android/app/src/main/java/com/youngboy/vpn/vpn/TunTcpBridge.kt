package com.youngboy.vpn.vpn

import com.jcraft.jsch.ChannelDirectTCPIP
import com.youngboy.vpn.engine.SshPayloadClient
import java.io.FileOutputStream
import java.net.InetAddress
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * Pont TCP IPv4 léger sur interface TUN Android :
 * - Intercepte les paquets TCP (proto = 6) sortant du TUN.
 * - Ouvre des canaux SSH direct-tcpip via SshPayloadClient sans bloquer la boucle TUN.
 * - Met à jour txBytes / rxBytes sur SshPayloadClient pour la mesure Mbps temps réel.
 */
class TunTcpBridge(
    private val sshClientProvider: () -> SshPayloadClient?,
    private val tunOutProvider: () -> FileOutputStream?,
    private val isRunning: () -> Boolean
) {
    private data class TcpKey(
        val srcPort: Int,
        val dstIp: Int,
        val dstPort: Int
    )

    private class TcpSession(
        val key: TcpKey,
        val srcIpBytes: ByteArray,
        val dstIpBytes: ByteArray,
        val serverSeq: AtomicLong,
        val clientSeq: AtomicLong
    ) {
        val closed = AtomicBoolean(false)
        val connected = AtomicBoolean(false)
        val outboundQueue = LinkedBlockingQueue<ByteArray>(512)

        @Volatile
        var channel: ChannelDirectTCPIP? = null

        @Volatile
        var lastActivityMs: Long = System.currentTimeMillis()
    }

    private val sessions = ConcurrentHashMap<TcpKey, TcpSession>()
    private val ipIdSeq = AtomicInteger(100)

    fun handleIpPacket(packet: ByteArray, len: Int, ihl: Int) {
        if (len < ihl + 20) return
        val ipTotalLen = (((packet[2].toInt() and 0xFF) shl 8) or (packet[3].toInt() and 0xFF)).coerceAtMost(len)
        if (ipTotalLen < ihl + 20) return

        val dataOffset = ((packet[ihl + 12].toInt() ushr 4) and 0x0F) * 4
        if (dataOffset < 20 || ihl + dataOffset > ipTotalLen) return

        val srcIpBytes = packet.copyOfRange(12, 16)
        val dstIpBytes = packet.copyOfRange(16, 20)
        val dstIpInt = ByteBuffer.wrap(dstIpBytes).int
        val srcPort = u16(packet, ihl)
        val dstPort = u16(packet, ihl + 2)
        val seqNum = u32(packet, ihl + 4)
        val ackNum = u32(packet, ihl + 8)
        val flags = packet[ihl + 13].toInt() and 0xFF

        val payloadOffset = ihl + dataOffset
        val payloadLen = (ipTotalLen - payloadOffset).coerceAtLeast(0)
        val key = TcpKey(srcPort = srcPort, dstIp = dstIpInt, dstPort = dstPort)

        val isFin = (flags and 0x01) != 0
        val isSyn = (flags and 0x02) != 0
        val isRst = (flags and 0x04) != 0
        val isAck = (flags and 0x10) != 0

        if (isRst) {
            sessions.remove(key)?.let { closeSession(it) }
            return
        }

        if (isSyn && !isAck) {
            sessions.remove(key)?.let { closeSession(it) }
            val ssh = sshClientProvider()
            if (ssh == null || !ssh.isConnected()) {
                sendTcpPacket(
                    srcIp = dstIpBytes,
                    dstIp = srcIpBytes,
                    srcPort = dstPort,
                    dstPort = srcPort,
                    seq = 0L,
                    ack = (seqNum + 1L) and 0xFFFFFFFFL,
                    flags = 0x14, // RST + ACK
                    payload = EMPTY_BYTES
                )
                return
            }

            val initialSeq = ((System.nanoTime() xor (srcPort.toLong() shl 16)) and 0x7FFFFFFFL).coerceAtLeast(1000L)
            val sess = TcpSession(
                key = key,
                srcIpBytes = srcIpBytes,
                dstIpBytes = dstIpBytes,
                serverSeq = AtomicLong(initialSeq),
                clientSeq = AtomicLong((seqNum + 1L) and 0xFFFFFFFFL)
            )
            sessions[key] = sess
            pruneIdleSessions()
            startSessionWorker(sess, ssh)
            return
        }

        val sess = sessions[key] ?: return
        if (sess.closed.get()) return
        sess.lastActivityMs = System.currentTimeMillis()

        if (payloadLen > 0) {
            val expected = sess.clientSeq.get()
            val diff = (seqNum - expected).toInt()
            if (diff == 0) {
                val data = packet.copyOfRange(payloadOffset, payloadOffset + payloadLen)
                sess.clientSeq.set((expected + payloadLen.toLong()) and 0xFFFFFFFFL)
                sess.outboundQueue.offer(data)
                sendAck(sess)
            } else if (diff < 0 && diff + payloadLen > 0) {
                val skip = -diff
                val data = packet.copyOfRange(payloadOffset + skip, payloadOffset + payloadLen)
                val adv = (payloadLen - skip).toLong()
                sess.clientSeq.set((expected + adv) and 0xFFFFFFFFL)
                sess.outboundQueue.offer(data)
                sendAck(sess)
            } else {
                // Duplicate or out-of-order segment: re-ACK expected sequence
                sendAck(sess)
            }
        }

        if (isFin) {
            sess.clientSeq.set((sess.clientSeq.get() + 1L) and 0xFFFFFFFFL)
            sendTcpPacket(
                srcIp = sess.dstIpBytes,
                dstIp = sess.srcIpBytes,
                srcPort = sess.key.dstPort,
                dstPort = sess.key.srcPort,
                seq = sess.serverSeq.getAndAdd(1L) and 0xFFFFFFFFL,
                ack = sess.clientSeq.get(),
                flags = 0x11, // FIN + ACK
                payload = EMPTY_BYTES
            )
            sessions.remove(key, sess)
            closeSession(sess)
        } else if (isAck && ackNum >= 0L) {
            sess.lastActivityMs = System.currentTimeMillis()
        }
    }

    fun closeAll() {
        val snapshot = sessions.values.toList()
        sessions.clear()
        for (sess in snapshot) {
            closeSession(sess)
        }
    }

    private fun startSessionWorker(sess: TcpSession, ssh: SshPayloadClient) {
        thread(isDaemon = true, name = "yb-tcp-${sess.key.srcPort}-${sess.key.dstPort}") {
            var ch: ChannelDirectTCPIP? = null
            try {
                val host = InetAddress.getByAddress(sess.dstIpBytes).hostAddress
                    ?: throw IllegalStateException("IP cible invalide")
                ch = ssh.openDirectTcp(host, sess.key.dstPort)
                if (sess.closed.get() || !isRunning()) {
                    runCatching { ch.disconnect() }
                    return@thread
                }
                sess.channel = ch

                // Send SYN+ACK to Android TCP stack
                val synSeq = sess.serverSeq.getAndAdd(1L) and 0xFFFFFFFFL
                sendTcpPacket(
                    srcIp = sess.dstIpBytes,
                    dstIp = sess.srcIpBytes,
                    srcPort = sess.key.dstPort,
                    dstPort = sess.key.srcPort,
                    seq = synSeq,
                    ack = sess.clientSeq.get(),
                    flags = 0x12, // SYN + ACK
                    payload = EMPTY_BYTES
                )
                sess.connected.set(true)

                val chIn = ch.inputStream
                val chOut = ch.outputStream

                // Downlink reader: SSH channel -> TUN PSH+ACK packets
                val readerThread = thread(isDaemon = true, name = "yb-tcp-rx-${sess.key.srcPort}") {
                    val buf = ByteArray(1360)
                    try {
                        while (!sess.closed.get() && isRunning() && !ch.isClosed) {
                            val n = chIn.read(buf)
                            if (n <= 0) break
                            sess.lastActivityMs = System.currentTimeMillis()
                            val chunk = if (n == buf.size) buf.copyOf() else buf.copyOf(n)
                            val seq = sess.serverSeq.getAndAdd(n.toLong()) and 0xFFFFFFFFL
                            sendTcpPacket(
                                srcIp = sess.dstIpBytes,
                                dstIp = sess.srcIpBytes,
                                srcPort = sess.key.dstPort,
                                dstPort = sess.key.srcPort,
                                seq = seq,
                                ack = sess.clientSeq.get(),
                                flags = 0x18, // PSH + ACK
                                payload = chunk
                            )
                            ssh.rxBytes.addAndGet(n.toLong())
                        }
                    } catch (_: Throwable) {
                        // Stream closed
                    } finally {
                        if (sess.closed.compareAndSet(false, true)) {
                            sendTcpPacket(
                                srcIp = sess.dstIpBytes,
                                dstIp = sess.srcIpBytes,
                                srcPort = sess.key.dstPort,
                                dstPort = sess.key.srcPort,
                                seq = sess.serverSeq.getAndAdd(1L) and 0xFFFFFFFFL,
                                ack = sess.clientSeq.get(),
                                flags = 0x11, // FIN + ACK
                                payload = EMPTY_BYTES
                            )
                            sessions.remove(sess.key, sess)
                            runCatching { ch.disconnect() }
                        }
                    }
                }

                // Uplink writer: TUN queued payloads -> SSH channel
                while (!sess.closed.get() && isRunning() && !ch.isClosed) {
                    val chunk = sess.outboundQueue.poll(500, TimeUnit.MILLISECONDS) ?: continue
                    sess.lastActivityMs = System.currentTimeMillis()
                    chOut.write(chunk)
                    chOut.flush()
                    ssh.txBytes.addAndGet(chunk.size.toLong())
                }
                runCatching { readerThread.join(250) }
            } catch (_: Throwable) {
                if (!sess.closed.get()) {
                    sendTcpPacket(
                        srcIp = sess.dstIpBytes,
                        dstIp = sess.srcIpBytes,
                        srcPort = sess.key.dstPort,
                        dstPort = sess.key.srcPort,
                        seq = sess.serverSeq.get() and 0xFFFFFFFFL,
                        ack = sess.clientSeq.get(),
                        flags = 0x14, // RST + ACK
                        payload = EMPTY_BYTES
                    )
                }
            } finally {
                sessions.remove(sess.key, sess)
                closeSession(sess)
                runCatching { ch?.disconnect() }
            }
        }
    }

    private fun sendAck(sess: TcpSession) {
        sendTcpPacket(
            srcIp = sess.dstIpBytes,
            dstIp = sess.srcIpBytes,
            srcPort = sess.key.dstPort,
            dstPort = sess.key.srcPort,
            seq = sess.serverSeq.get() and 0xFFFFFFFFL,
            ack = sess.clientSeq.get() and 0xFFFFFFFFL,
            flags = 0x10,
            payload = EMPTY_BYTES
        )
    }

    private fun closeSession(sess: TcpSession) {
        sess.closed.set(true)
        sess.outboundQueue.clear()
        runCatching { sess.channel?.disconnect() }
    }

    private fun pruneIdleSessions() {
        if (sessions.size < 48) return
        val cutoff = System.currentTimeMillis() - 120_000L
        for ((k, s) in sessions.entries) {
            if (s.lastActivityMs < cutoff || s.closed.get()) {
                if (sessions.remove(k, s)) {
                    closeSession(s)
                }
            }
        }
    }

    private fun sendTcpPacket(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        seq: Long,
        ack: Long,
        flags: Int,
        payload: ByteArray
    ) {
        val tunOut = tunOutProvider() ?: return
        val ipHeaderLen = 20
        val tcpHeaderLen = 20
        val totalLen = ipHeaderLen + tcpHeaderLen + payload.size
        val buf = ByteBuffer.allocate(totalLen)

        // IPv4 Header
        buf.put(0x45.toByte())
        buf.put(0x00.toByte())
        buf.putShort(totalLen.toShort())
        buf.putShort((ipIdSeq.incrementAndGet() and 0xFFFF).toShort())
        buf.putShort(0x4000.toShort())
        buf.put(64.toByte())
        buf.put(6.toByte()) // TCP
        buf.putShort(0) // IP checksum placeholder
        buf.put(srcIp)
        buf.put(dstIp)

        // TCP Header
        buf.putShort((srcPort and 0xFFFF).toShort())
        buf.putShort((dstPort and 0xFFFF).toShort())
        buf.putInt((seq and 0xFFFFFFFFL).toInt())
        buf.putInt((ack and 0xFFFFFFFFL).toInt())
        buf.put(((tcpHeaderLen / 4) shl 4).toByte())
        buf.put((flags and 0xFF).toByte())
        buf.putShort(0xFFFF.toShort()) // 65535 window
        buf.putShort(0) // TCP checksum placeholder
        buf.putShort(0) // Urgent pointer
        if (payload.isNotEmpty()) {
            buf.put(payload)
        }

        val raw = buf.array()
        // IPv4 checksum
        buf.putShort(10, onesComplementChecksum(raw, 0, ipHeaderLen, 0).toShort())

        // TCP pseudo-header checksum
        var pseudo = 0
        pseudo += u16(srcIp, 0) + u16(srcIp, 2)
        pseudo += u16(dstIp, 0) + u16(dstIp, 2)
        pseudo += 6 // protocol TCP
        pseudo += tcpHeaderLen + payload.size
        val tcpCsum = onesComplementChecksum(raw, ipHeaderLen, tcpHeaderLen + payload.size, pseudo)
        buf.putShort(ipHeaderLen + 16, tcpCsum.toShort())

        synchronized(tunOut) {
            runCatching { tunOut.write(raw) }
        }
    }

    private fun onesComplementChecksum(data: ByteArray, offset: Int, length: Int, initialSum: Int): Int {
        var sum = initialSum
        var i = offset
        val end = offset + length
        while (i + 1 < end) {
            sum += ((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) {
            sum += (data[i].toInt() and 0xFF) shl 8
        }
        while ((sum ushr 16) != 0) {
            sum = (sum and 0xFFFF) + (sum ushr 16)
        }
        return sum.inv() and 0xFFFF
    }

    private fun u16(buf: ByteArray, idx: Int): Int =
        ((buf[idx].toInt() and 0xFF) shl 8) or (buf[idx + 1].toInt() and 0xFF)

    private fun u32(buf: ByteArray, idx: Int): Long =
        ((buf[idx].toLong() and 0xFFL) shl 24) or
            ((buf[idx + 1].toLong() and 0xFFL) shl 16) or
            ((buf[idx + 2].toLong() and 0xFFL) shl 8) or
            (buf[idx + 3].toLong() and 0xFFL)

    companion object {
        private val EMPTY_BYTES = ByteArray(0)
    }
}
