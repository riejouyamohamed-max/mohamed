package com.youngboy.vpn.engine

import android.content.Context
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.time.LocalTime
import java.time.format.DateTimeFormatter

/**
 * Journal réel du tunnel : mémoire (affiché dans l'onglet Logs) + fichier persistant
 * (filesDir/tunnel.log, rotation à 512 Ko) + Logcat.
 * Thread-safe : appelable depuis le service, les sockets et l'UI. Ne lève jamais d'exception.
 * Les mots de passe SSH ne sont JAMAIS écrits dans les logs.
 */
object TunnelLog {

    enum class Level(val tag: String) { DEBUG("D"), INFO("I"), WARN("W"), ERROR("E") }

    data class Entry(val time: String, val level: Level, val msg: String)

    private const val MAX_MEMORY = 1000
    private const val MAX_FILE_BYTES = 512 * 1024L
    private const val LOGCAT_TAG = "YoungBoyVPN"

    private val lock = Any()
    private val formatter = DateTimeFormatter.ofPattern("HH:mm:ss")
    private val _entries = MutableStateFlow<List<Entry>>(emptyList())
    val entries: StateFlow<List<Entry>> = _entries

    @Volatile
    private var file: File? = null

    /** Idempotent : peut être appelé plusieurs fois (activité, service). */
    fun init(context: Context) {
        synchronized(lock) {
            if (file != null) return
            val f = File(context.applicationContext.filesDir, "tunnel.log")
            file = f
            runCatching {
                if (f.exists()) {
                    val old = f.readLines().takeLast(300).map { line ->
                        // format fichier : HH:mm:ss|L|message (retours à la ligne encodés en \u001E)
                        val p = line.split("|", limit = 3)
                        if (p.size == 3) {
                            val lvl = Level.values().firstOrNull { it.tag == p[1] } ?: Level.INFO
                            Entry(p[0], lvl, p[2].replace('\u001E', '\n'))
                        } else Entry("--:--:--", Level.INFO, line)
                    }
                    _entries.value = old
                }
            }
        }
    }

    fun d(msg: String) = log(Level.DEBUG, msg)
    fun i(msg: String) = log(Level.INFO, msg)
    fun w(msg: String) = log(Level.WARN, msg)
    fun e(msg: String) = log(Level.ERROR, msg)

    fun log(level: Level, msg: String) {
        runCatching {
            val entry = Entry(LocalTime.now().format(formatter), level, msg)
            when (level) {
                Level.DEBUG -> Log.d(LOGCAT_TAG, msg)
                Level.INFO -> Log.i(LOGCAT_TAG, msg)
                Level.WARN -> Log.w(LOGCAT_TAG, msg)
                Level.ERROR -> Log.e(LOGCAT_TAG, msg)
            }
            synchronized(lock) {
                _entries.value = (_entries.value + entry).takeLast(MAX_MEMORY)
                appendToFile(entry)
            }
        }
    }

    fun clear() {
        synchronized(lock) {
            _entries.value = emptyList()
            runCatching { file?.delete() }
        }
    }

    fun asText(): String = _entries.value.joinToString("\n") { "${it.time} [${it.level.tag}] ${it.msg}" }

    private fun appendToFile(entry: Entry) {
        val f = file ?: return
        runCatching {
            if (f.exists() && f.length() > MAX_FILE_BYTES) {
                val keep = f.readLines().takeLast(400)
                f.writeText(keep.joinToString("\n", postfix = "\n"))
            }
            f.appendText("${entry.time}|${entry.level.tag}|${entry.msg.replace('\n', '\u001E')}\n")
        }
    }
}
