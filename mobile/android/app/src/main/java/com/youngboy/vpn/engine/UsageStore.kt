package com.youngboy.vpn.engine

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.time.LocalDate

data class UsageTotals(
    val totalRx: Long = 0L,
    val totalTx: Long = 0L,
    val todayRx: Long = 0L,
    val todayTx: Long = 0L,
    val monthRx: Long = 0L,
    val monthTx: Long = 0L,
    val sessionRx: Long = 0L,
    val sessionTx: Long = 0L,
    val sinceMs: Long = 0L
) {
    val total: Long get() = totalRx + totalTx
    val today: Long get() = todayRx + todayTx
    val month: Long get() = monthRx + monthTx
    val session: Long get() = sessionRx + sessionTx
}

/**
 * Compteur de consommation CUMULÉ (octets réellement passés dans le tunnel), conservé entre les sessions
 * et les redémarrages : total depuis la dernière remise à zéro, aujourd'hui, ce mois-ci, session en cours.
 * Alimenté chaque seconde par le service ; écrit sur disque au plus toutes les 5 s et à l'arrêt.
 */
object UsageStore {
    private const val PREFS = "usage_counter"
    private const val FLUSH_EVERY_MS = 5_000L

    private val _state = MutableStateFlow(UsageTotals())
    val state: StateFlow<UsageTotals> = _state

    private var prefs: SharedPreferences? = null
    private var cur = UsageTotals()
    private var dayKey = ""
    private var monthKey = ""
    private var lastFlushAt = 0L
    private var dirty = false

    @Synchronized
    fun init(context: Context) {
        if (prefs != null) return
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs = p
        val today = LocalDate.now()
        dayKey = today.toString()
        monthKey = today.toString().substring(0, 7)
        val sameDay = p.getString("dayKey", "") == dayKey
        val sameMonth = p.getString("monthKey", "") == monthKey
        cur = UsageTotals(
            totalRx = p.getLong("totalRx", 0L),
            totalTx = p.getLong("totalTx", 0L),
            todayRx = if (sameDay) p.getLong("todayRx", 0L) else 0L,
            todayTx = if (sameDay) p.getLong("todayTx", 0L) else 0L,
            monthRx = if (sameMonth) p.getLong("monthRx", 0L) else 0L,
            monthTx = if (sameMonth) p.getLong("monthTx", 0L) else 0L,
            sessionRx = 0L,
            sessionTx = 0L,
            sinceMs = p.getLong("sinceMs", System.currentTimeMillis())
        )
        _state.value = cur
    }

    @Synchronized
    fun startSession() {
        cur = cur.copy(sessionRx = 0L, sessionTx = 0L)
        _state.value = cur
    }

    /** Ajoute des octets reçus / envoyés (deltas, jamais négatifs). */
    @Synchronized
    fun add(rx: Long, tx: Long) {
        if (prefs == null || (rx <= 0L && tx <= 0L)) return
        val r = rx.coerceAtLeast(0L)
        val t = tx.coerceAtLeast(0L)
        val today = LocalDate.now()
        val d = today.toString()
        if (d != dayKey) {
            dayKey = d
            cur = cur.copy(todayRx = 0L, todayTx = 0L)
        }
        val m = d.substring(0, 7)
        if (m != monthKey) {
            monthKey = m
            cur = cur.copy(monthRx = 0L, monthTx = 0L)
        }
        cur = cur.copy(
            totalRx = cur.totalRx + r, totalTx = cur.totalTx + t,
            todayRx = cur.todayRx + r, todayTx = cur.todayTx + t,
            monthRx = cur.monthRx + r, monthTx = cur.monthTx + t,
            sessionRx = cur.sessionRx + r, sessionTx = cur.sessionTx + t
        )
        _state.value = cur
        dirty = true
        val now = System.currentTimeMillis()
        if (now - lastFlushAt >= FLUSH_EVERY_MS) flushLocked(now)
    }

    @Synchronized
    fun flush() {
        flushLocked(System.currentTimeMillis())
    }

    @Synchronized
    fun reset() {
        val now = System.currentTimeMillis()
        cur = UsageTotals(sinceMs = now)
        _state.value = cur
        dirty = true
        flushLocked(now)
    }

    private fun flushLocked(now: Long) {
        val p = prefs ?: return
        if (!dirty) return
        p.edit()
            .putLong("totalRx", cur.totalRx).putLong("totalTx", cur.totalTx)
            .putLong("todayRx", cur.todayRx).putLong("todayTx", cur.todayTx)
            .putLong("monthRx", cur.monthRx).putLong("monthTx", cur.monthTx)
            .putLong("sinceMs", cur.sinceMs)
            .putString("dayKey", dayKey).putString("monthKey", monthKey)
            .apply()
        dirty = false
        lastFlushAt = now
    }
}
