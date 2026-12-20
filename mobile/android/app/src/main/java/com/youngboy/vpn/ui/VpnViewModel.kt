package com.youngboy.vpn.ui

import android.app.Application
import android.content.Intent
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.youngboy.vpn.BuildConfig
import com.youngboy.vpn.crypto.EncryptedSecretStore
import com.youngboy.vpn.engine.EngineSupportRegistry
import com.youngboy.vpn.engine.SmartServerSelector
import com.youngboy.vpn.model.AppSettings
import com.youngboy.vpn.model.AuthUserInfo
import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.CatalogServer
import com.youngboy.vpn.model.LogEntry
import com.youngboy.vpn.model.NetworkTweak
import com.youngboy.vpn.model.SmartServerNode
import com.youngboy.vpn.model.SpeedBoostConfig
import com.youngboy.vpn.model.TunnelState
import com.youngboy.vpn.model.TunnelStats
import com.youngboy.vpn.model.UdpTunnelConfig
import com.youngboy.vpn.model.VpnProfileConfig
import com.youngboy.vpn.model.VpnProtocolType
import com.youngboy.vpn.network.ApiClient
import com.youngboy.vpn.parser.CatalogParser
import com.youngboy.vpn.parser.ConfigImporter
import com.youngboy.vpn.parser.ImportResult
import com.youngboy.vpn.vpn.TunnelStateBus
import com.youngboy.vpn.vpn.YoungBoyVpnService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class VpnUiState(
    val settings: AppSettings,
    val user: AuthUserInfo? = null,
    val isLoggedIn: Boolean = false,
    val profiles: List<VpnProfileConfig> = emptyList(),
    val servers: List<SmartServerNode> = emptyList(),
    val catalogVersion: String = "4.2.7",
    val catalogServers: List<CatalogServer> = emptyList(),
    val catalogTweaks: List<NetworkTweak> = emptyList(),
    val remainingTimeSec: Long = 6L * 3600L,
    val addTimeMinutes: Int = 300,
    val loading: Boolean = false,
    val syncingCatalog: Boolean = false,
    val bannerMessage: String? = null,
    val isErrorBanner: Boolean = false
)

class VpnViewModel(application: Application) : AndroidViewModel(application) {

    private val store = EncryptedSecretStore(application)
    private val apiClient = ApiClient(
        baseUrlProvider = { _ui.value.settings.apiBaseUrl },
        tokenProvider = { store.getSessionToken() }
    )

    private val _ui = MutableStateFlow(
        VpnUiState(
            settings = store.getSettings(BuildConfig.DEFAULT_API_URL),
            user = store.getUserInfo(),
            isLoggedIn = !store.getSessionToken().isNullOrBlank(),
            profiles = store.getProfiles(),
            remainingTimeSec = store.getRemainingTimeSec(6L * 3600L)
        )
    )
    val ui: StateFlow<VpnUiState> = _ui
    val tunnelStats: StateFlow<TunnelStats> = TunnelStateBus.stats
    val tunnelLogs: StateFlow<List<LogEntry>> = TunnelStateBus.logs

    init {
        loadBundledOrCachedCatalog()
        startTimeLeftTicker()
        if (_ui.value.isLoggedIn) {
            refreshBackendData(forceBenchmark = false)
        }
    }

    private fun startTimeLeftTicker() {
        viewModelScope.launch {
            while (true) {
                delay(1000L)
                if (tunnelStats.value.state == TunnelState.CONNECTED && _ui.value.remainingTimeSec > 0L) {
                    val next = (_ui.value.remainingTimeSec - 1L).coerceAtLeast(0L)
                    store.saveRemainingTimeSec(next)
                    _ui.value = _ui.value.copy(remainingTimeSec = next)
                }
            }
        }
    }

    private fun loadBundledOrCachedCatalog() {
        viewModelScope.launch(Dispatchers.IO) {
            val cached = store.getCachedCatalogJson()
            val rawJson = cached ?: runCatching {
                getApplication<Application>().assets
                    .open("server-vpn-hana-pro-vpn-decoded.json")
                    .bufferedReader()
                    .use { it.readText() }
            }.getOrNull()

            if (!rawJson.isNullOrBlank()) {
                runCatching { CatalogParser.parse(rawJson) }.onSuccess { parsed ->
                    applyParsedCatalog(mergeWithBundledWrg(parsed))
                }
            }
        }
    }

    private fun mergeWithBundledWrg(parsed: com.youngboy.vpn.parser.ParsedCatalog): com.youngboy.vpn.parser.ParsedCatalog {
        val wrgJson = runCatching {
            getApplication<Application>().assets
                .open("configs/orange-wrg.json")
                .bufferedReader()
                .use { it.readText() }
        }.getOrNull() ?: return parsed

        val (wrgServers, wrgTweak) = runCatching {
            CatalogParser.parseWrgBundle(wrgJson, startIndex = parsed.servers.size)
        }.getOrNull() ?: return parsed

        if (wrgServers.isEmpty()) return parsed
        val mergedServers = (parsed.servers.filter { it.protocol != VpnProtocolType.WRG } + wrgServers)
        val mergedTweaks = if (wrgTweak != null && parsed.tweaks.none { it.id == wrgTweak.id }) {
            parsed.tweaks + wrgTweak.copy(index = parsed.tweaks.size)
        } else {
            parsed.tweaks
        }
        return parsed.copy(servers = mergedServers, tweaks = mergedTweaks)
    }

    private fun applyParsedCatalog(parsed: com.youngboy.vpn.parser.ParsedCatalog) {
        val curSettings = _ui.value.settings
        val defaultTweakId = if (curSettings.selectedTweakId.isNotBlank() &&
            parsed.tweaks.any { it.id == curSettings.selectedTweakId }
        ) {
            curSettings.selectedTweakId
        } else {
            parsed.tweaks.firstOrNull {
                it.isCameroon && it.name.contains("Orange", ignoreCase = true)
            }?.id ?: parsed.tweaks.firstOrNull { it.isCameroon }?.id
                ?: parsed.tweaks.firstOrNull()?.id.orEmpty()
        }

        val defaultServerId = if (curSettings.selectedCatalogServerId == "auto" ||
            parsed.servers.any { it.id == curSettings.selectedCatalogServerId }
        ) {
            curSettings.selectedCatalogServerId
        } else {
            parsed.servers.firstOrNull { it.name.contains("MASTER SERVER - 1", ignoreCase = true) }?.id
                ?: parsed.servers.firstOrNull()?.id ?: "auto"
        }

        val updatedSettings = curSettings.copy(
            selectedTweakId = defaultTweakId,
            selectedCatalogServerId = defaultServerId
        )
        store.saveSettings(updatedSettings)

        val defSec = (parsed.defTimeMin.coerceAtLeast(30)) * 60L
        val currentRemaining = store.getRemainingTimeSec(defSec)
        _ui.value = _ui.value.copy(
            settings = updatedSettings,
            catalogVersion = parsed.version,
            catalogServers = parsed.servers,
            catalogTweaks = parsed.tweaks,
            remainingTimeSec = currentRemaining,
            addTimeMinutes = parsed.addTimeMin.coerceAtLeast(30)
        )
        TunnelStateBus.publish(TunnelStateBus.stats.value.copy(configVersion = parsed.version))
    }

    fun syncCatalogAndProbeServers() {
        viewModelScope.launch {
            _ui.value = _ui.value.copy(syncingCatalog = true)
            TunnelStateBus.appendLog("INFO", "Synchronisation du catalogue & test de latence serveurs...")
            runCatching {
                withContext(Dispatchers.IO) {
                    val baseUrl = _ui.value.settings.apiBaseUrl.trim()
                    if (baseUrl.isNotBlank() && !baseUrl.contains("example.com")) {
                        runCatching { apiClient.fetchCatalogRawJson() }.getOrNull()?.let { remoteJson ->
                            val parsed = CatalogParser.parse(remoteJson)
                            store.saveCachedCatalogJson(remoteJson)
                            applyParsedCatalog(mergeWithBundledWrg(parsed))
                        }
                    }
                    val current = _ui.value.catalogServers
                    current.mapIndexed { idx, srv ->
                        if (idx < 20) SmartServerSelector.probeCatalogServer(srv, timeoutMs = 1800) else srv
                    }
                }
            }.onSuccess { probed ->
                _ui.value = _ui.value.copy(
                    syncingCatalog = false,
                    catalogServers = probed,
                    bannerMessage = "Catalogue v${_ui.value.catalogVersion} synchronisé (${probed.count { it.reachable == true }} serveur(s) joignable(s))"
                )
            }.onFailure { err ->
                _ui.value = _ui.value.copy(
                    syncingCatalog = false,
                    bannerMessage = err.message ?: "Échec synchronisation",
                    isErrorBanner = true
                )
            }
        }
    }

    fun addTime() {
        val addSec = _ui.value.addTimeMinutes.coerceAtLeast(30) * 60L
        val next = _ui.value.remainingTimeSec + addSec
        store.saveRemainingTimeSec(next)
        _ui.value = _ui.value.copy(
            remainingTimeSec = next,
            bannerMessage = "+${_ui.value.addTimeMinutes / 60}h ajoutées au compteur."
        )
    }

    fun clearBanner() {
        _ui.value = _ui.value.copy(bannerMessage = null, isErrorBanner = false)
    }

    fun clearLogs() {
        TunnelStateBus.clearLogs()
    }

    fun updateSettings(transform: (AppSettings) -> AppSettings) {
        val next = transform(_ui.value.settings)
        store.saveSettings(next)
        _ui.value = _ui.value.copy(settings = next)
    }

    fun selectCatalogServer(serverId: String) {
        updateSettings {
            it.copy(
                selectedCatalogServerId = serverId,
                smartSelection = (serverId == "auto")
            )
        }
    }

    fun selectTweak(tweakId: String) {
        updateSettings { it.copy(selectedTweakId = tweakId, customModeEnabled = false) }
    }

    fun setCustomMode(enabled: Boolean) {
        updateSettings { it.copy(customModeEnabled = enabled) }
    }

    fun selectProfile(profileId: String) {
        updateSettings { it.copy(activeProfileId = profileId, customModeEnabled = true) }
    }

    fun selectServer(key: String) {
        updateSettings { it.copy(selectedServerKey = key, smartSelection = (key == "auto")) }
    }

    fun deleteProfile(profileId: String) {
        store.deleteProfile(profileId)
        val refreshed = store.getProfiles()
        _ui.value = _ui.value.copy(profiles = refreshed)
    }

    fun saveCustomServerProfile(
        existingId: String?,
        label: String,
        serverAddress: String,
        username: String,
        password: String,
        sshPort: Int,
        protocolMode: String,
        udpConfig: UdpTunnelConfig
    ) {
        val cleanHost = serverAddress.trim()
        val cleanUser = username.trim()
        if (cleanHost.isEmpty() || cleanUser.isEmpty() || password.isBlank()) {
            _ui.value = _ui.value.copy(
                bannerMessage = "Adresse serveur, nom d'utilisateur et mot de passe requis.",
                isErrorBanner = true
            )
            return
        }
        val cleanLabel = label.trim().ifBlank { "$cleanUser ($cleanHost)" }
        val existing = existingId?.let { id -> _ui.value.profiles.firstOrNull { it.id == id } }
        val effectiveUdp = udpConfig.copy(
            enabled = protocolMode != "ssh_payload",
            protocolMode = protocolMode
        )
        val profile = VpnProfileConfig(
            id = existing?.id ?: "custom-${cleanHost}-${System.currentTimeMillis()}",
            label = cleanLabel,
            sourceFormat = existing?.sourceFormat ?: "custom-server",
            sshhost = cleanHost,
            port = sshPort.coerceIn(1, 65535),
            sshuser = cleanUser,
            sshpass = password,
            front = existing?.front?.ifBlank { cleanHost } ?: cleanHost,
            distribution = existing?.distribution?.ifBlank { cleanHost } ?: cleanHost,
            backend = existing?.backend?.ifBlank { "crashlyticsreports-pa.googleapis.com" } ?: "crashlyticsreports-pa.googleapis.com",
            payload = existing?.payload.orEmpty(),
            fallbackHosts = listOf(cleanHost, "m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com").distinct(),
            boost = existing?.boost ?: SpeedBoostConfig(),
            protocolMode = protocolMode,
            udpConfig = effectiveUdp,
            expiresAt = existing?.expiresAt ?: (System.currentTimeMillis() + 4L * 86_400_000L),
            onlineCode = existing?.onlineCode
        )

        store.upsertProfile(profile)
        updateSettings { it.copy(activeProfileId = profile.id, customModeEnabled = true) }
        _ui.value = _ui.value.copy(
            profiles = store.getProfiles(),
            bannerMessage = "Serveur Custom enregistré (${profile.protocolMode.uppercase()}) : ${profile.label}",
            isErrorBanner = false
        )

        if (_ui.value.isLoggedIn && _ui.value.settings.apiBaseUrl.isNotBlank()) {
            viewModelScope.launch(Dispatchers.IO) {
                runCatching { apiClient.saveCustomServer(profile) }
            }
        }
    }

    fun login(serverUrl: String, username: String, password: String) {
        viewModelScope.launch {
            _ui.value = _ui.value.copy(loading = true, bannerMessage = null)
            updateSettings { it.copy(apiBaseUrl = serverUrl.trim()) }
            runCatching {
                withContext(Dispatchers.IO) { apiClient.login(username, password) }
            }.onSuccess { (token, user) ->
                store.saveSessionToken(token)
                store.saveUserInfo(user)
                _ui.value = _ui.value.copy(
                    loading = false,
                    isLoggedIn = true,
                    user = user,
                    bannerMessage = "Connecté (${user.username} · ${user.role})",
                    isErrorBanner = false
                )
                refreshBackendData(forceBenchmark = false)
            }.onFailure { err ->
                _ui.value = _ui.value.copy(
                    loading = false,
                    bannerMessage = err.message ?: "Échec de connexion",
                    isErrorBanner = true
                )
            }
        }
    }

    fun logout() {
        store.clearAuth()
        _ui.value = _ui.value.copy(
            isLoggedIn = false,
            user = null,
            bannerMessage = "Session déconnectée (les profils offline et le catalogue restent disponibles)."
        )
    }

    fun refreshBackendData(forceBenchmark: Boolean = true) {
        if (!_ui.value.isLoggedIn) return
        viewModelScope.launch {
            _ui.value = _ui.value.copy(loading = true)
            runCatching {
                withContext(Dispatchers.IO) {
                    val servers = apiClient.fetchServers(forceBenchmark)
                    val localProbed = SmartServerSelector.rankNodes(
                        servers.map { SmartServerSelector.probeTcpNode(it, samples = 1) }
                    )
                    val apiProfiles = apiClient.fetchProfiles()
                    localProbed to apiProfiles
                }
            }.onSuccess { (servers, apiProfiles) ->
                val offlineProfiles = store.getProfiles().filter { it.sourceFormat != "api" }
                val merged = (offlineProfiles + apiProfiles).distinctBy { it.id }
                store.saveProfiles(merged)
                val activeId = _ui.value.settings.activeProfileId ?: merged.firstOrNull()?.id
                if (activeId != _ui.value.settings.activeProfileId) {
                    updateSettings { it.copy(activeProfileId = activeId) }
                }
                _ui.value = _ui.value.copy(
                    loading = false,
                    servers = servers,
                    profiles = merged,
                    bannerMessage = if (forceBenchmark) "Smart Server actualisé (${servers.count { it.available }} actif(s))" else null,
                    isErrorBanner = false
                )
            }.onFailure { err ->
                _ui.value = _ui.value.copy(
                    loading = false,
                    bannerMessage = err.message ?: "Erreur synchronisation serveur",
                    isErrorBanner = true
                )
            }
        }
    }

    fun importConfig(rawText: String) {
        viewModelScope.launch {
            _ui.value = _ui.value.copy(loading = true, bannerMessage = null)
            runCatching {
                withContext(Dispatchers.IO) {
                    when (val res = ConfigImporter.parse(rawText)) {
                        is ImportResult.ReadyProfile -> res.profile
                        is ImportResult.OnlineCodeToken -> {
                            if (res.serverUrl.isNotBlank() && _ui.value.settings.apiBaseUrl.isBlank()) {
                                updateSettings { it.copy(apiBaseUrl = res.serverUrl) }
                            }
                            apiClient.resolveOnlineCode(res.rawCode)
                        }
                    }
                }
            }.onSuccess { imported ->
                store.upsertProfile(imported)
                updateSettings { it.copy(activeProfileId = imported.id, customModeEnabled = true) }
                _ui.value = _ui.value.copy(
                    loading = false,
                    profiles = store.getProfiles(),
                    bannerMessage = "Importé (${imported.sourceFormat}) : ${imported.label}",
                    isErrorBanner = false
                )
            }.onFailure { err ->
                _ui.value = _ui.value.copy(
                    loading = false,
                    bannerMessage = err.message ?: "Impossible d'importer cette configuration.",
                    isErrorBanner = true
                )
            }
        }
    }

    fun getSelectedCatalogServer(): CatalogServer? {
        val state = _ui.value
        if (state.catalogServers.isEmpty()) return null
        if (state.settings.selectedCatalogServerId == "auto") {
            val activeTweak = getSelectedTweak()
            val preferredProto = when {
                activeTweak?.useWrgServer == true -> VpnProtocolType.WRG
                activeTweak?.useOvpnServer == true -> VpnProtocolType.OVPN
                activeTweak?.useSshServer == true -> VpnProtocolType.SSH
                else -> null
            }
            val preferCloudFront = activeTweak != null && (
                activeTweak.serverDnsMode == 1 ||
                    activeTweak.proxyHost.contains("peddygist", ignoreCase = true) ||
                    activeTweak.payload.contains("cloudfront", ignoreCase = true) ||
                    (activeTweak.useOvpnServer && !activeTweak.customProxy)
                )
            return SmartServerSelector.pickBestCatalogServer(
                servers = state.catalogServers,
                preferredProtocol = preferredProto,
                preferCloudFront = preferCloudFront
            ) ?: state.catalogServers.firstOrNull()
        }
        return state.catalogServers.firstOrNull { it.id == state.settings.selectedCatalogServerId }
            ?: state.catalogServers.firstOrNull()
    }

    fun getSelectedTweak(): NetworkTweak? {
        val state = _ui.value
        return state.catalogTweaks.firstOrNull { it.id == state.settings.selectedTweakId }
            ?: state.catalogTweaks.firstOrNull()
    }

    fun getProtocolSupportStatus(protocol: VpnProtocolType): com.youngboy.vpn.engine.EngineCapability {
        val nativeDir = getApplication<Application>().applicationInfo.nativeLibraryDir
        return EngineSupportRegistry.checkSupport(protocol, nativeDir)
    }

    fun startVpnConnection() {
        val state = _ui.value
        val activeCustomProfile = state.profiles.firstOrNull { it.id == state.settings.activeProfileId }
            ?: state.profiles.firstOrNull()

        val tunedProfile: VpnProfileConfig
        val serverName: String

        if (state.settings.customModeEnabled) {
            if (activeCustomProfile == null) {
                _ui.value = state.copy(
                    bannerMessage = "Mode Custom actif : importez un fichier (.npvs / .dark) ou ajoutez un serveur custom.",
                    isErrorBanner = true
                )
                return
            }
            tunedProfile = activeCustomProfile.copy(
                boost = activeCustomProfile.boost.copy(enabled = state.settings.speedBoostEnabled)
            )
            serverName = activeCustomProfile.label
        } else {
            val catSrv = getSelectedCatalogServer()
            val catTweak = getSelectedTweak()
            if (catSrv == null) {
                if (activeCustomProfile != null) {
                    tunedProfile = activeCustomProfile.copy(
                        boost = activeCustomProfile.boost.copy(enabled = state.settings.speedBoostEnabled)
                    )
                    serverName = activeCustomProfile.label
                } else {
                    _ui.value = state.copy(
                        bannerMessage = "Aucun serveur ou profil disponible.",
                        isErrorBanner = true
                    )
                    return
                }
            } else {
                tunedProfile = CatalogPayloadResolver.buildExecutionProfile(
                    server = catSrv,
                    tweak = catTweak,
                    boostEnabled = state.settings.speedBoostEnabled
                )
                serverName = catSrv.name
            }
        }

        val ctx = getApplication<Application>()
        val intent = Intent(ctx, YoungBoyVpnService::class.java).apply {
            action = YoungBoyVpnService.ACTION_CONNECT
            putExtra(YoungBoyVpnService.EXTRA_PROFILE_JSON, tunedProfile.toJson().toString())
            putExtra(YoungBoyVpnService.EXTRA_SERVER_NAME, serverName)
            putExtra(YoungBoyVpnService.EXTRA_AUTO_SELECTED, state.settings.smartSelection)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(intent)
        } else {
            ctx.startService(intent)
        }
    }

    fun stopVpnConnection() {
        val ctx = getApplication<Application>()
        val intent = Intent(ctx, YoungBoyVpnService::class.java).apply {
            action = YoungBoyVpnService.ACTION_DISCONNECT
        }
        ctx.startService(intent)
    }

    fun isTunnelActive(): Boolean =
        tunnelStats.value.state != TunnelState.DISCONNECTED && tunnelStats.value.state != TunnelState.ERROR
}
