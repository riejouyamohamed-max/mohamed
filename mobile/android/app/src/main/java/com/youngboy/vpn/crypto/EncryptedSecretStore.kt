package com.youngboy.vpn.crypto

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.youngboy.vpn.model.AppSettings
import com.youngboy.vpn.model.AuthUserInfo
import com.youngboy.vpn.model.VpnProfileConfig
import org.json.JSONArray
import org.json.JSONObject

class EncryptedSecretStore(context: Context) {

    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "youngboy_vpn_secure_store",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun saveSessionToken(token: String) {
        prefs.edit().putString(KEY_TOKEN, token).apply()
    }

    fun getSessionToken(): String? = prefs.getString(KEY_TOKEN, null)?.takeIf { it.isNotBlank() }

    fun saveUserInfo(user: AuthUserInfo?) {
        if (user == null) {
            prefs.edit().remove(KEY_USER).apply()
            return
        }
        val json = JSONObject().apply {
            put("id", user.id)
            put("username", user.username)
            put("role", user.role)
            put("dailyUsed", user.dailyUsed)
            put("dailyLimit", user.dailyLimit)
            put("retentionDays", user.retentionDays)
        }
        prefs.edit().putString(KEY_USER, json.toString()).apply()
    }

    fun getUserInfo(): AuthUserInfo? {
        val raw = prefs.getString(KEY_USER, null) ?: return null
        return runCatching {
            val o = JSONObject(raw)
            AuthUserInfo(
                id = o.optInt("id"),
                username = o.optString("username"),
                role = o.optString("role", "public"),
                dailyUsed = o.optInt("dailyUsed", 0),
                dailyLimit = o.optInt("dailyLimit", 0),
                retentionDays = o.optInt("retentionDays", 4)
            )
        }.getOrNull()
    }

    fun clearAuth() {
        prefs.edit().remove(KEY_TOKEN).remove(KEY_USER).apply()
    }

    fun saveProfiles(profiles: List<VpnProfileConfig>) {
        val arr = JSONArray()
        profiles.forEach { arr.put(it.toJson()) }
        prefs.edit().putString(KEY_PROFILES, arr.toString()).apply()
    }

    fun getProfiles(): List<VpnProfileConfig> {
        val raw = prefs.getString(KEY_PROFILES, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            val list = mutableListOf<VpnProfileConfig>()
            for (i in 0 until arr.length()) {
                val p = VpnProfileConfig.fromJson(arr.getJSONObject(i))
                if (!p.isExpired()) {
                    list.add(p)
                }
            }
            list
        }.getOrDefault(emptyList())
    }

    fun upsertProfile(profile: VpnProfileConfig) {
        val current = getProfiles().filterNot { it.id == profile.id }.toMutableList()
        current.add(0, profile)
        saveProfiles(current)
    }

    fun deleteProfile(id: String) {
        saveProfiles(getProfiles().filterNot { it.id == id })
    }

    fun saveSettings(settings: AppSettings) {
        val json = JSONObject().apply {
            put("apiBaseUrl", settings.apiBaseUrl)
            put("autoReconnect", settings.autoReconnect)
            put("smartSelection", settings.smartSelection)
            put("speedBoostEnabled", settings.speedBoostEnabled)
            put("notificationsEnabled", settings.notificationsEnabled)
            put("selectedServerKey", settings.selectedServerKey)
            if (settings.activeProfileId != null) put("activeProfileId", settings.activeProfileId)
            put("selectedCatalogServerId", settings.selectedCatalogServerId)
            put("selectedTweakId", settings.selectedTweakId)
            put("customModeEnabled", settings.customModeEnabled)
        }
        prefs.edit().putString(KEY_SETTINGS, json.toString()).apply()
    }

    fun getSettings(defaultApiUrl: String): AppSettings {
        val raw = prefs.getString(KEY_SETTINGS, null)
            ?: return AppSettings(apiBaseUrl = defaultApiUrl)
        return runCatching {
            val o = JSONObject(raw)
            AppSettings(
                apiBaseUrl = o.optString("apiBaseUrl", defaultApiUrl).ifBlank { defaultApiUrl },
                autoReconnect = o.optBoolean("autoReconnect", true),
                smartSelection = o.optBoolean("smartSelection", true),
                speedBoostEnabled = o.optBoolean("speedBoostEnabled", true),
                notificationsEnabled = o.optBoolean("notificationsEnabled", true),
                selectedServerKey = o.optString("selectedServerKey", "auto"),
                activeProfileId = o.optString("activeProfileId", "").ifBlank { null },
                selectedCatalogServerId = o.optString("selectedCatalogServerId", "auto"),
                selectedTweakId = o.optString("selectedTweakId", ""),
                customModeEnabled = o.optBoolean("customModeEnabled", false)
            )
        }.getOrDefault(AppSettings(apiBaseUrl = defaultApiUrl))
    }

    fun saveCachedCatalogJson(rawJson: String) {
        prefs.edit().putString(KEY_CATALOG_JSON, rawJson).apply()
    }

    fun getCachedCatalogJson(): String? =
        prefs.getString(KEY_CATALOG_JSON, null)?.takeIf { it.isNotBlank() }

    fun getRemainingTimeSec(defaultSec: Long): Long =
        prefs.getLong(KEY_REMAINING_SEC, defaultSec).coerceAtLeast(0L)

    fun saveRemainingTimeSec(sec: Long) {
        prefs.edit().putLong(KEY_REMAINING_SEC, sec.coerceAtLeast(0L)).apply()
    }

    companion object {
        private const val KEY_TOKEN = "auth_token"
        private const val KEY_USER = "auth_user"
        private const val KEY_PROFILES = "vpn_profiles"
        private const val KEY_SETTINGS = "app_settings"
        private const val KEY_CATALOG_JSON = "cached_catalog_json"
        private const val KEY_REMAINING_SEC = "remaining_time_sec"
    }
}
