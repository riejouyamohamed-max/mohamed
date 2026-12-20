package com.youngboy.vpn.engine

import com.youngboy.vpn.model.VpnProfileConfig
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

object Hysteria2ConfigBuilder {

    fun buildConfigYaml(profile: VpnProfileConfig, socksPort: Int = 10808): String {
        val host = profile.sshhost.trim()
        val portOrRange = profile.udpConfig.portHopping.trim().ifBlank {
            profile.udpConfig.udpPort.toString()
        }
        val auth = if (profile.sshuser.isNotBlank() && profile.sshpass.isNotBlank()) {
            "${profile.sshuser}:${profile.sshpass}"
        } else {
            profile.sshpass.ifBlank { profile.sshuser }
        }
        val sni = profile.sni.ifBlank { host }
        return buildString {
            appendLine("server: $host:$portOrRange")
            appendLine("auth: \"$auth\"")
            if (profile.udpConfig.obfsType == "salamander" && profile.udpConfig.obfsPassword.isNotBlank()) {
                appendLine("obfs:")
                appendLine("  type: salamander")
                appendLine("  salamander:")
                appendLine("    password: \"${profile.udpConfig.obfsPassword}\"")
            }
            appendLine("tls:")
            appendLine("  sni: \"$sni\"")
            appendLine("  insecure: true")
            appendLine("bandwidth:")
            appendLine("  up: ${profile.udpConfig.upMbps} mbps")
            appendLine("  down: ${profile.udpConfig.downMbps} mbps")
            appendLine("socks5:")
            appendLine("  listen: 127.0.0.1:${socksPort.coerceIn(1, 65535)}")
        }
    }
}

/**
 * Lanceur natif Hysteria2 QUIC (libhysteria2.so) ouvrant un proxy SOCKS5 local sur 127.0.0.1:10808.
 */
class Hysteria2Engine(
    private val filesDir: File,
    private val nativeLibDir: String,
    private val onLog: (String) -> Unit
) {
    private var process: Process? = null
    private val active = AtomicBoolean(false)

    fun isRunning(): Boolean = active.get() && (process?.isAlive == true)

    fun start(profile: VpnProfileConfig, socksPort: Int = 10808, timeoutMs: Long = 7_000L) {
        stop()
        val bin = File(nativeLibDir, "libhysteria2.so")
        require(bin.exists()) { "Binaire Hysteria2 natif (libhysteria2.so) introuvable." }

        val workDir = File(filesDir, "hy2_run").apply { mkdirs() }
        val yaml = Hysteria2ConfigBuilder.buildConfigYaml(profile, socksPort)
        val cfgFile = File(workDir, "config.yaml").apply { writeText(yaml) }
        active.set(true)

        val pb = ProcessBuilder(bin.absolutePath, "client", "-c", cfgFile.absolutePath)
        pb.redirectErrorStream(true)
        onLog("Démarrage Hysteria2 -> ${profile.sshhost}:${profile.udpConfig.portHopping}")
        val proc = pb.start()
        process = proc

        thread(isDaemon = true, name = "yb-hy2-log") {
            runCatching {
                BufferedReader(InputStreamReader(proc.inputStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (line.isNotBlank()) onLog("hy2: $line")
                    }
                }
            }
        }

        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline && proc.isAlive) {
            val open = runCatching {
                Socket().use { s ->
                    s.connect(InetSocketAddress("127.0.0.1", socksPort), 350)
                }
                true
            }.getOrDefault(false)
            if (open) {
                onLog("Hysteria2 prêt sur 127.0.0.1:$socksPort")
                return
            }
            Thread.sleep(180)
        }

        stop()
        throw IllegalStateException("Hysteria2 n'a pas ouvert le proxy SOCKS5 127.0.0.1:$socksPort.")
    }

    fun stop() {
        active.set(false)
        runCatching { process?.destroy() }
        process = null
    }
}
