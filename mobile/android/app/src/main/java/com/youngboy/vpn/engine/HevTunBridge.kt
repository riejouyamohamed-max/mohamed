package com.youngboy.vpn.engine

import java.io.File

/**
 * Pont JNI vers libhev-socks5-tunnel.so (compilé avec -DPKGNAME=com/youngboy/vpn/engine -DCLSNAME=HevTunBridge).
 * Route l'ensemble du trafic TCP + UDP d'un ParcelFileDescriptor TUN vers un proxy SOCKS5 local (127.0.0.1:port).
 */
object HevTunBridge {

    @Volatile
    private var loaded: Boolean = false

    init {
        loaded = runCatching {
            System.loadLibrary("hev-socks5-tunnel")
            true
        }.getOrDefault(false)
    }

    fun isAvailable(): Boolean = loaded

    @JvmStatic
    external fun TProxyStartService(configPath: String, fd: Int)

    @JvmStatic
    external fun TProxyStopService()

    @JvmStatic
    external fun TProxyGetStats(): LongArray

    fun writeSocks5Config(
        configFile: File,
        mtu: Int,
        socksPort: Int,
        ipv4Address: String = "10.88.0.2",
        socksUser: String = "",
        socksPass: String = ""
    ): File {
        val authBlock = if (socksUser.isNotBlank() && socksPass.isNotBlank()) {
            """
            |  username: '$socksUser'
            |  password: '$socksPass'
            """.trimMargin()
        } else {
            ""
        }
        val content = buildString {
            appendLine("tunnel:")
            appendLine("  name: tun0")
            appendLine("  mtu: ${mtu.coerceIn(512, 1500)}")
            appendLine("  multi-queue: false")
            appendLine("  ipv4: $ipv4Address")
            appendLine("socks5:")
            appendLine("  port: ${socksPort.coerceIn(1, 65535)}")
            appendLine("  address: '127.0.0.1'")
            appendLine("  udp: 'udp'")
            if (authBlock.isNotBlank()) appendLine(authBlock)
            appendLine("misc:")
            appendLine("  task-stack-size: 81920")
            appendLine("  connect-timeout: 5000")
            appendLine("  read-write-timeout: 60000")
            appendLine("  log-level: warn")
        }
        configFile.writeText(content)
        return configFile
    }
}
