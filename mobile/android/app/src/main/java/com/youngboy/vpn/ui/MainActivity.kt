package com.youngboy.vpn.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccessTime
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import com.youngboy.vpn.model.CatalogServer
import com.youngboy.vpn.model.LogEntry
import com.youngboy.vpn.model.NetworkTweak
import com.youngboy.vpn.model.TunnelState
import com.youngboy.vpn.model.TunnelStats
import com.youngboy.vpn.model.TweakFilterTab
import com.youngboy.vpn.model.UdpTunnelConfig
import com.youngboy.vpn.model.VpnProfileConfig
import com.youngboy.vpn.model.VpnProtocolType
import java.io.BufferedReader
import java.io.InputStreamReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.random.Random

class MainActivity : ComponentActivity() {

    private val viewModel: VpnViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncomingIntent(intent)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Color(0xFF4F46E5),
                    secondary = Color(0xFF38BDF8),
                    background = Color(0xFF070C18),
                    surface = Color(0xFF0F172A),
                    onBackground = Color(0xFFF1F5F9),
                    onSurface = Color(0xFFF1F5F9)
                )
            ) {
                YoungBoyVpnApp(viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        val uri = intent?.data ?: return
        val raw = uri.toString()
        if (raw.startsWith("ybvpn://") || raw.startsWith("darktunnel://") || raw.startsWith("udpcustom://") || raw.startsWith("hysteria")) {
            viewModel.importConfig(raw)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun YoungBoyVpnApp(viewModel: VpnViewModel) {
    val ui by viewModel.ui.collectAsState()
    val stats by viewModel.tunnelStats.collectAsState()
    val logs by viewModel.tunnelLogs.collectAsState()
    val ctx = LocalContext.current

    var showServerModal by remember { mutableStateOf(false) }
    var showNetworkModal by remember { mutableStateOf(false) }
    var showCustomProfilesModal by remember { mutableStateOf(false) }
    var showImportDialog by remember { mutableStateOf(false) }
    var showCustomServerDialog by remember { mutableStateOf(false) }
    var showSettingsModal by remember { mutableStateOf(false) }
    var showLogsSheet by remember { mutableStateOf(false) }
    var editingProfile by remember { mutableStateOf<VpnProfileConfig?>(null) }

    val vpnPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == android.app.Activity.RESULT_OK) {
            viewModel.startVpnConnection()
        }
    }

    val notifPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    val filePickerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                ctx.contentResolver.openInputStream(uri)?.use { stream ->
                    BufferedReader(InputStreamReader(stream)).readText()
                }
            }.getOrNull()?.let { content ->
                viewModel.importConfig(content)
                showImportDialog = false
            }
        }
    }

    fun requestStartVpn() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        val prep = VpnService.prepare(ctx)
        if (prep != null) {
            vpnPermissionLauncher.launch(prep)
        } else {
            viewModel.startVpnConnection()
        }
    }

    val selectedCatalogServer = viewModel.getSelectedCatalogServer()
    val selectedTweak = viewModel.getSelectedTweak()
    val activeCustomProfile = ui.profiles.firstOrNull { it.id == ui.settings.activeProfileId }
        ?: ui.profiles.firstOrNull()

    val currentProtocol = if (ui.settings.customModeEnabled && activeCustomProfile != null) {
        VpnProtocolType.fromProtocolMode(activeCustomProfile.protocolMode)
    } else {
        selectedCatalogServer?.protocol ?: VpnProtocolType.SSH
    }
    val supportCheck = viewModel.getProtocolSupportStatus(currentProtocol)

    Scaffold(
        containerColor = Color(0xFF070C18),
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = Color(0xFF0B1222),
                    titleContentColor = Color.White,
                    navigationIconContentColor = Color.White,
                    actionIconContentColor = Color.White
                ),
                navigationIcon = {
                    IconButton(onClick = { showSettingsModal = true }) {
                        Icon(Icons.Default.Menu, contentDescription = "Menu & Compte")
                    }
                },
                title = {
                    Text(
                        "YoungBoy VPN",
                        fontWeight = FontWeight.Bold,
                        fontSize = 19.sp
                    )
                },
                actions = {
                    IconButton(onClick = { showImportDialog = true }) {
                        Icon(Icons.Default.FolderOpen, contentDescription = "Importer .npvs/.dark")
                    }
                    IconButton(
                        onClick = { viewModel.syncCatalogAndProbeServers() },
                        enabled = !ui.syncingCatalog
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = "Actualiser serveurs")
                    }
                    IconButton(onClick = { showSettingsModal = true }) {
                        Icon(Icons.Default.MoreVert, contentDescription = "Paramètres")
                    }
                }
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (ui.bannerMessage != null) {
                    Card(
                        colors = CardDefaults.cardColors(
                            containerColor = if (ui.isErrorBanner) Color(0xFF451A1A) else Color(0xFF0E293B)
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { viewModel.clearBanner() }
                    ) {
                        Text(
                            text = ui.bannerMessage.orEmpty(),
                            color = if (ui.isErrorBanner) Color(0xFFFCA5A5) else Color(0xFFBAE6FD),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(11.dp)
                        )
                    }
                }

                // Hero status emblem + speed + version/IP
                HeroStatusSection(
                    stats = stats,
                    configVersion = ui.catalogVersion,
                    onClickOrb = {
                        if (stats.state == TunnelState.DISCONNECTED || stats.state == TunnelState.ERROR) {
                            requestStartVpn()
                        } else {
                            viewModel.stopVpnConnection()
                        }
                    }
                )

                // Server Selector Card (mirrors AR PRO VPN server selector card)
                ServerSelectorCard(
                    isAuto = ui.settings.selectedCatalogServerId == "auto",
                    server = selectedCatalogServer,
                    customProfile = if (ui.settings.customModeEnabled) activeCustomProfile else null,
                    protocolBadge = currentProtocol.badge,
                    onClick = {
                        if (ui.settings.customModeEnabled) {
                            showCustomProfilesModal = true
                        } else {
                            showServerModal = true
                        }
                    }
                )

                // Network / Tweak Selector Card with Custom switch
                NetworkTweakCard(
                    customEnabled = ui.settings.customModeEnabled,
                    tweak = selectedTweak,
                    customProfile = activeCustomProfile,
                    onToggleCustom = { enabled ->
                        viewModel.setCustomMode(enabled)
                        if (enabled && ui.profiles.isEmpty()) {
                            showCustomProfilesModal = true
                        }
                    },
                    onClickCard = {
                        if (ui.settings.customModeEnabled) {
                            showCustomProfilesModal = true
                        } else {
                            showNetworkModal = true
                        }
                    }
                )

                if (!supportCheck.supported) {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color(0xFF2D1B09)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = supportCheck.reason,
                            color = Color(0xFFFCD34D),
                            fontSize = 11.sp,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }

                // TIME LEFT card
                TimeLeftCard(
                    remainingSec = ui.remainingTimeSec,
                    addHours = (ui.addTimeMinutes / 60).coerceAtLeast(1),
                    onAddTime = { viewModel.addTime() }
                )

                // Primary START / STOP CTA button
                val isActive = stats.state == TunnelState.CONNECTED ||
                    stats.state == TunnelState.CONNECTING ||
                    stats.state == TunnelState.RECONNECTING
                Button(
                    onClick = {
                        if (isActive) viewModel.stopVpnConnection() else requestStartVpn()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isActive) Color(0xFFDC2626) else Color(0xFF5B4BDB)
                    ),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                ) {
                    Text(
                        text = when (stats.state) {
                            TunnelState.CONNECTED -> "STOP"
                            TunnelState.CONNECTING -> "CONNECTING... (STOP)"
                            TunnelState.RECONNECTING -> "RECONNECTING... (STOP)"
                            else -> "START"
                        },
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        letterSpacing = 1.sp
                    )
                }
            }

            // Bottom SHOW LOGS strip
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (ui.isLoggedIn && ui.user != null) {
                        "${ui.user?.username} (${ui.user?.role})"
                    } else {
                        "Mode hors-ligne / Catalogue"
                    },
                    fontSize = 11.sp,
                    color = Color(0xFF64748B)
                )
                TextButton(onClick = { showLogsSheet = true }) {
                    Icon(Icons.Default.Terminal, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("SHOW LOGS (${logs.size})", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                }
            }
        }
    }

    // Server Picker Dialog
    if (showServerModal) {
        ServerSelectorDialog(
            servers = ui.catalogServers,
            selectedServerId = ui.settings.selectedCatalogServerId,
            onDismiss = { showServerModal = false },
            onSelect = { srvId ->
                viewModel.selectCatalogServer(srvId)
                showServerModal = false
            }
        )
    }

    // Network / Tweak Picker Dialog (Local Networks / All Networks + Search)
    if (showNetworkModal) {
        NetworkTweakSelectorDialog(
            tweaks = ui.catalogTweaks,
            selectedTweakId = ui.settings.selectedTweakId,
            onDismiss = { showNetworkModal = false },
            onSelect = { twId ->
                viewModel.selectTweak(twId)
                showNetworkModal = false
            }
        )
    }

    // Custom Imported Configs Dialog (when Custom switch is ON)
    if (showCustomProfilesModal) {
        CustomProfilesDialog(
            profiles = ui.profiles,
            activeProfileId = ui.settings.activeProfileId,
            onDismiss = { showCustomProfilesModal = false },
            onSelect = { id ->
                viewModel.selectProfile(id)
                showCustomProfilesModal = false
            },
            onOpenImport = {
                showCustomProfilesModal = false
                showImportDialog = true
            },
            onOpenAddCustom = {
                showCustomProfilesModal = false
                editingProfile = null
                showCustomServerDialog = true
            },
            onEdit = { p ->
                showCustomProfilesModal = false
                editingProfile = p
                showCustomServerDialog = true
            },
            onDelete = { id -> viewModel.deleteProfile(id) }
        )
    }

    // Import Config Dialog (.npvs, .dark, ybvpn://, udpcustom://, hysteria2://)
    if (showImportDialog) {
        var codeInput by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showImportDialog = false },
            title = { Text("Importer une configuration") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Collez un code online (ybvpn://online/...), offline (ybvpn://offline/...), udpcustom://, hysteria2:// ou le contenu d'un fichier .npvs / .dark.",
                        fontSize = 13.sp,
                        color = Color(0xFF94A3B8)
                    )
                    OutlinedTextField(
                        value = codeInput,
                        onValueChange = { codeInput = it },
                        label = { Text("Code ou URI UDP/SSH") },
                        minLines = 3,
                        maxLines = 6,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedButton(
                        onClick = { filePickerLauncher.launch(arrayOf("*/*")) },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.CloudDownload, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Choisir fichier .npvs ou .dark")
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.importConfig(codeInput)
                        showImportDialog = false
                    },
                    enabled = codeInput.isNotBlank()
                ) { Text("Importer") }
            },
            dismissButton = {
                TextButton(onClick = { showImportDialog = false }) { Text("Fermer") }
            }
        )
    }

    // Custom UDP / SSH Server Dialog
    if (showCustomServerDialog) {
        val appHostDefault = remember(ui.settings.apiBaseUrl) {
            runCatching { java.net.URI(ui.settings.apiBaseUrl).host }.getOrNull().orEmpty()
        }
        CustomServerDialog(
            initial = editingProfile,
            defaultAppHost = appHostDefault,
            onDismiss = { showCustomServerDialog = false },
            onSave = { label, host, user, pass, sshPort, mode, udpCfg ->
                viewModel.saveCustomServerProfile(
                    existingId = editingProfile?.id,
                    label = label,
                    serverAddress = host,
                    username = user,
                    password = pass,
                    sshPort = sshPort,
                    protocolMode = mode,
                    udpConfig = udpCfg
                )
                showCustomServerDialog = false
            }
        )
    }

    // Settings & Account Modal
    if (showSettingsModal) {
        Dialog(onDismissRequest = { showSettingsModal = false }) {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = Color(0xFF0F172A),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 580.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Compte & Paramètres", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        TextButton(onClick = { showSettingsModal = false }) { Text("Fermer") }
                    }
                    HorizontalDivider(color = Color(0xFF1E293B))
                    Spacer(Modifier.height(10.dp))
                    SettingsContent(
                        ui = ui,
                        onLogin = { url, user, pass -> viewModel.login(url, user, pass) },
                        onLogout = { viewModel.logout() },
                        onToggleAutoReconnect = { v -> viewModel.updateSettings { it.copy(autoReconnect = v) } },
                        onToggleSmart = { v -> viewModel.updateSettings { it.copy(smartSelection = v) } },
                        onToggleBoost = { v -> viewModel.updateSettings { it.copy(speedBoostEnabled = v) } },
                        onToggleNotif = { v -> viewModel.updateSettings { it.copy(notificationsEnabled = v) } },
                        onOpenImport = {
                            showSettingsModal = false
                            showImportDialog = true
                        },
                        onOpenCustom = {
                            showSettingsModal = false
                            editingProfile = null
                            showCustomServerDialog = true
                        }
                    )
                }
            }
        }
    }

    // SHOW LOGS Bottom Sheet
    if (showLogsSheet) {
        ModalBottomSheet(
            onDismissRequest = { showLogsSheet = false },
            containerColor = Color(0xFF0B1222)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp)
                    .heightIn(min = 260.dp, max = 460.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Journal Connexion VPN", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Row {
                        TextButton(onClick = { viewModel.clearLogs() }) { Text("Effacer") }
                        TextButton(onClick = { showLogsSheet = false }) { Text("Fermer") }
                    }
                }
                HorizontalDivider(color = Color(0xFF1E293B))
                Spacer(Modifier.height(8.dp))
                if (logs.isEmpty()) {
                    Text(
                        "Aucun événement enregistré. Appuyez sur START pour démarrer.",
                        color = Color(0xFF94A3B8),
                        fontSize = 12.sp
                    )
                } else {
                    val fmt = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        items(logs.reversed()) { log ->
                            LogRow(log, fmt)
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

@Composable
private fun HeroStatusSection(
    stats: TunnelStats,
    configVersion: String,
    onClickOrb: () -> Unit
) {
    val stateLabel = when (stats.state) {
        TunnelState.CONNECTED -> "Connected"
        TunnelState.CONNECTING -> "Connecting..."
        TunnelState.RECONNECTING -> "Reconnecting..."
        TunnelState.ERROR -> "Error"
        TunnelState.DISCONNECTED -> "Disconnected"
    }
    val stateColor = when (stats.state) {
        TunnelState.CONNECTED -> Color(0xFF22C55E)
        TunnelState.CONNECTING, TunnelState.RECONNECTING -> Color(0xFFF59E0B)
        TunnelState.ERROR -> Color(0xFFEF4444)
        TunnelState.DISCONNECTED -> Color(0xFFEF4444)
    }

    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF0D1526)),
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 18.dp, horizontal = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(106.dp)
                    .clip(CircleShape)
                    .background(
                        Brush.radialGradient(
                            listOf(Color(0xFF312E81), Color(0xFF1E1B4B), Color(0xFF0F172A))
                        )
                    )
                    .border(3.dp, stateColor, CircleShape)
                    .clickable { onClickOrb() },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        Icons.Default.Shield,
                        contentDescription = null,
                        tint = Color(0xFF38BDF8),
                        modifier = Modifier.size(40.dp)
                    )
                    Text(
                        "YOUNGBOY",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = Color(0xFFE0E7FF)
                    )
                }
            }

            Spacer(Modifier.height(10.dp))
            Text(
                text = stateLabel,
                color = stateColor,
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp
            )
            if (stats.statusMessage.isNotBlank() && stats.statusMessage != "Prêt à connecter") {
                Text(
                    text = stats.statusMessage,
                    color = Color(0xFF94A3B8),
                    fontSize = 11.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        Icons.Default.ArrowUpward,
                        contentDescription = null,
                        tint = Color(0xFF94A3B8),
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = String.format(Locale.US, "%.1f KB/s", stats.uploadKbPerSec),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color(0xFFE2E8F0)
                    )
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        Icons.Default.ArrowDownward,
                        contentDescription = null,
                        tint = Color(0xFF94A3B8),
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = String.format(Locale.US, "%.1f KB/s", stats.downloadKbPerSec),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color(0xFFE2E8F0)
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly
            ) {
                Text(
                    text = "Config Version $configVersion",
                    fontSize = 12.sp,
                    color = Color(0xFFCBD5E1)
                )
                Text(
                    text = "Local IP: ${stats.localIp}",
                    fontSize = 12.sp,
                    color = Color(0xFFCBD5E1)
                )
            }
        }
    }
}

@Composable
private fun ServerSelectorCard(
    isAuto: Boolean,
    server: CatalogServer?,
    customProfile: VpnProfileConfig?,
    protocolBadge: String,
    onClick: () -> Unit
) {
    val flagEmoji = if (customProfile != null) "🛠️" else flagCodeToEmoji(server?.flag.orEmpty())
    val title = when {
        customProfile != null -> customProfile.label
        isAuto && server != null -> "Auto (${server.name})"
        server != null -> server.name
        else -> "Auto Select Server"
    }
    val sub = when {
        customProfile != null -> "${customProfile.sshuser}@${customProfile.sshhost}"
        server != null -> server.info.ifBlank { "Stable | Fast | Universal" }
        else -> "Random / Best Ping"
    }

    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF111B30)),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Text(flagEmoji, fontSize = 24.sp)
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(
                        text = title,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = sub,
                        fontSize = 12.sp,
                        color = Color(0xFF94A3B8),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0xFF1E293B))
                    .border(1.dp, Color(0xFF334155), RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 5.dp)
            ) {
                Text(
                    text = protocolBadge,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFFE2E8F0)
                )
            }
        }
    }
}

@Composable
private fun NetworkTweakCard(
    customEnabled: Boolean,
    tweak: NetworkTweak?,
    customProfile: VpnProfileConfig?,
    onToggleCustom: (Boolean) -> Unit,
    onClickCard: () -> Unit
) {
    val title = when {
        customEnabled && customProfile != null -> customProfile.label
        customEnabled -> "Choisir config importée (.npvs/.dark/UDP)"
        tweak != null -> tweak.name
        else -> "Sélectionner un réseau / tweak"
    }
    val sub = when {
        customEnabled && customProfile != null -> "Importée (${customProfile.sourceFormat}) · ${customProfile.protocolMode}"
        customEnabled -> "Appuyez pour importer ou sélectionner"
        else -> tweak?.info?.ifBlank { "Working | Promo | 0 Credit" } ?: "Working | Promo | 0 Credit"
    }
    val iconText = if (customEnabled) "📦" else if (tweak?.isCameroon == true) "🇨🇲" else "🌐"

    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF111B30)),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClickCard() }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Text(iconText, fontSize = 24.sp)
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(
                        text = title,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = sub,
                        fontSize = 12.sp,
                        color = Color(0xFF94A3B8),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Custom", fontSize = 12.sp, color = Color(0xFFCBD5E1))
                Spacer(Modifier.width(6.dp))
                Switch(checked = customEnabled, onCheckedChange = onToggleCustom)
            }
        }
    }
}

@Composable
private fun TimeLeftCard(
    remainingSec: Long,
    addHours: Int,
    onAddTime: () -> Unit
) {
    val h = remainingSec / 3600L
    val m = (remainingSec % 3600L) / 60L
    val s = remainingSec % 60L
    val formatted = String.format(Locale.US, "%02dh:%02dm:%02ds", h, m, s)

    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF111B30)),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    Icons.Default.AccessTime,
                    contentDescription = null,
                    tint = Color(0xFFF59E0B),
                    modifier = Modifier.size(28.dp)
                )
                Spacer(Modifier.width(12.dp))
                Column {
                    Text("TIME LEFT", fontSize = 11.sp, color = Color(0xFF94A3B8), fontWeight = FontWeight.SemiBold)
                    Text(formatted, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Color.White)
                }
            }
            Button(
                onClick = onAddTime,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF5B4BDB)),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("Add +${addHours}hrs", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun ServerSelectorDialog(
    servers: List<CatalogServer>,
    selectedServerId: String,
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit
) {
    var protoFilter by remember { mutableStateOf<VpnProtocolType?>(null) }
    val filtered = remember(servers, protoFilter) {
        if (protoFilter == null) servers else servers.filter { it.protocol == protoFilter }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = Color(0xFF0F172A),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 560.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text("Sélectionner un serveur (${filtered.size})", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Spacer(Modifier.height(8.dp))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    FilterChip(
                        selected = protoFilter == null,
                        onClick = { protoFilter = null },
                        label = { Text("ALL", fontSize = 10.sp) }
                    )
                    listOf(
                        VpnProtocolType.WRG,
                        VpnProtocolType.OVPN,
                        VpnProtocolType.SSH,
                        VpnProtocolType.SLOWDNS,
                        VpnProtocolType.UDP,
                        VpnProtocolType.V2RAY
                    ).forEach { p ->
                        FilterChip(
                            selected = protoFilter == p,
                            onClick = { protoFilter = p },
                            label = { Text(p.badge, fontSize = 10.sp) }
                        )
                    }
                }

                Spacer(Modifier.height(6.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        val isAuto = selectedServerId == "auto"
                        ServerPickerRow(
                            flag = "🌐",
                            title = "Auto Select Server",
                            subtitle = "Random / Meilleur serveur actif",
                            badge = "AUTO",
                            selected = isAuto,
                            onClick = { onSelect("auto") }
                        )
                    }
                    items(filtered, key = { it.id }) { srv ->
                        val latTxt = srv.latencyMs?.let { "${it} ms" } ?: srv.info
                        ServerPickerRow(
                            flag = flagCodeToEmoji(srv.flag),
                            title = srv.name,
                            subtitle = "$latTxt · ${srv.primaryHost.ifBlank { "DNSTT" }}",
                            badge = srv.protocol.badge,
                            selected = selectedServerId == srv.id,
                            onClick = { onSelect(srv.id) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ServerPickerRow(
    flag: String,
    title: String,
    subtitle: String,
    badge: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) Color(0xFF172554) else Color(0xFF1E293B))
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
            Text(flag, fontSize = 22.sp)
            Spacer(Modifier.width(10.dp))
            Column {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(subtitle, fontSize = 11.sp, color = Color(0xFF94A3B8), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0xFF0F172A))
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                Text(badge, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.width(8.dp))
            Icon(
                imageVector = if (selected) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked,
                contentDescription = null,
                tint = if (selected) Color(0xFF22C55E) else Color(0xFF64748B)
            )
        }
    }
}

@Composable
private fun NetworkTweakSelectorDialog(
    tweaks: List<NetworkTweak>,
    selectedTweakId: String,
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit
) {
    var search by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf(TweakFilterTab.LOCAL) }

    val filtered = remember(tweaks, tab, search) {
        val base = if (tab == TweakFilterTab.LOCAL) {
            tweaks.filter { it.isCameroon }.ifEmpty { tweaks }
        } else {
            tweaks
        }
        val q = search.trim()
        if (q.isEmpty()) base else base.filter { it.name.contains(q, ignoreCase = true) || it.info.contains(q, ignoreCase = true) }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = Color(0xFF0F172A),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = { Text("Search network name") },
                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))

                TabRow(
                    selectedTabIndex = if (tab == TweakFilterTab.LOCAL) 0 else 1,
                    containerColor = Color(0xFF1E293B)
                ) {
                    Tab(
                        selected = tab == TweakFilterTab.LOCAL,
                        onClick = { tab = TweakFilterTab.LOCAL },
                        text = { Text("Local Networks") }
                    )
                    Tab(
                        selected = tab == TweakFilterTab.ALL,
                        onClick = { tab = TweakFilterTab.ALL },
                        text = { Text("All Networks (${tweaks.size})") }
                    )
                }

                Spacer(Modifier.height(8.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(filtered, key = { it.id }) { tw ->
                        val selected = tw.id == selectedTweakId
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (selected) Color(0xFF172554) else Color(0xFF1E293B))
                                .clickable { onSelect(tw.id) }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(tw.name, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    "Working | Promo | 0 Credit · Mode ${tw.mode}",
                                    fontSize = 11.sp,
                                    color = Color(0xFF94A3B8)
                                )
                            }
                            RadioButton(selected = selected, onClick = { onSelect(tw.id) })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CustomProfilesDialog(
    profiles: List<VpnProfileConfig>,
    activeProfileId: String?,
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit,
    onOpenImport: () -> Unit,
    onOpenAddCustom: () -> Unit,
    onEdit: (VpnProfileConfig) -> Unit,
    onDelete: (String) -> Unit
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = Color(0xFF0F172A),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 560.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Configurations Custom & Importées", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(onClick = onOpenImport, modifier = Modifier.weight(1f)) {
                        Text("Importer .npvs/.dark", fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = onOpenAddCustom, modifier = Modifier.weight(1f)) {
                        Text("+ Serveur UDP/SSH", fontSize = 12.sp)
                    }
                }
                if (profiles.isEmpty()) {
                    Text(
                        "Aucune configuration importée. Cliquez sur « Importer » ou « + Serveur UDP/SSH ».",
                        fontSize = 13.sp,
                        color = Color(0xFF94A3B8)
                    )
                } else {
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(profiles, key = { it.id }) { p ->
                            val selected = p.id == activeProfileId
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (selected) Color(0xFF172554) else Color(0xFF1E293B))
                                    .clickable { onSelect(p.id) }
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(p.label, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${p.sshuser}@${p.sshhost} · ${p.protocolMode}", fontSize = 11.sp, color = Color(0xFF94A3B8))
                                }
                                Row {
                                    IconButton(onClick = { onEdit(p) }) {
                                        Icon(Icons.Default.Tune, contentDescription = "Éditer", tint = Color(0xFF38BDF8))
                                    }
                                    IconButton(onClick = { onDelete(p.id) }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Supprimer", tint = Color(0xFFF87171))
                                    }
                                }
                            }
                        }
                    }
                }
                TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) {
                    Text("Fermer")
                }
            }
        }
    }
}

@Composable
private fun LogRow(log: LogEntry, fmt: SimpleDateFormat) {
    val color = when (log.level) {
        "ERR" -> Color(0xFFF87171)
        "WARN" -> Color(0xFFFBBF24)
        "OK" -> Color(0xFF4ADE80)
        else -> Color(0xFFCBD5E1)
    }
    Text(
        text = "[${fmt.format(Date(log.tsMs))}] [${log.level}] ${log.message}",
        color = color,
        fontSize = 11.sp,
        fontFamily = FontFamily.Monospace
    )
}

@Composable
private fun SettingsContent(
    ui: VpnUiState,
    onLogin: (String, String, String) -> Unit,
    onLogout: () -> Unit,
    onToggleAutoReconnect: (Boolean) -> Unit,
    onToggleSmart: (Boolean) -> Unit,
    onToggleBoost: (Boolean) -> Unit,
    onToggleNotif: (Boolean) -> Unit,
    onOpenImport: () -> Unit,
    onOpenCustom: () -> Unit
) {
    var apiUrl by remember(ui.settings.apiBaseUrl) { mutableStateOf(ui.settings.apiBaseUrl) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        if (ui.isLoggedIn && ui.user != null) {
            Text("Compte connecté : ${ui.user.username}", fontWeight = FontWeight.SemiBold)
            Text(
                "Rôle : ${ui.user.role} · Quota : ${ui.user.dailyUsed}/${ui.user.dailyLimit} · Validité : ${ui.user.retentionDays} jours",
                fontSize = 12.sp,
                color = Color(0xFF94A3B8)
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onOpenCustom) { Text("Serveur Custom", fontSize = 12.sp) }
                OutlinedButton(onClick = onOpenImport) { Text("Importer", fontSize = 12.sp) }
            }
            OutlinedButton(
                onClick = onLogout,
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFFF87171))
            ) { Text("Déconnexion") }
        } else {
            Text("Connexion au serveur YoungBoy Engine", fontWeight = FontWeight.SemiBold)
            OutlinedTextField(
                value = apiUrl,
                onValueChange = { apiUrl = it },
                label = { Text("URL du serveur (HTTPS)") },
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                label = { Text("Identifiant") },
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Mot de passe") },
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )
            Button(
                onClick = { onLogin(apiUrl, username, password) },
                enabled = apiUrl.isNotBlank() && username.isNotBlank() && password.isNotBlank() && !ui.loading,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Se connecter") }
        }

        HorizontalDivider(color = Color(0xFF1E293B))
        SettingRow("Reconnexion automatique", ui.settings.autoReconnect, onToggleAutoReconnect)
        SettingRow("Sélection intelligente des serveurs", ui.settings.smartSelection, onToggleSmart)
        SettingRow("Optimisation réseau (TCP/UDP Buffers)", ui.settings.speedBoostEnabled, onToggleBoost)
        SettingRow("Notifications de statut VPN", ui.settings.notificationsEnabled, onToggleNotif)
    }
}

@Composable
private fun CustomServerDialog(
    initial: VpnProfileConfig?,
    defaultAppHost: String,
    onDismiss: () -> Unit,
    onSave: (String, String, String, String, Int, String, UdpTunnelConfig) -> Unit
) {
    var label by remember(initial) { mutableStateOf(initial?.label ?: "Serveur UDP App") }
    var serverHost by remember(initial) { mutableStateOf(initial?.sshhost ?: defaultAppHost) }
    var username by remember(initial) { mutableStateOf(initial?.sshuser ?: "") }
    var password by remember(initial) { mutableStateOf(initial?.sshpass ?: "") }
    var sshPortStr by remember(initial) { mutableStateOf((initial?.port ?: 80).toString()) }
    var protocolMode by remember(initial) { mutableStateOf(initial?.protocolMode ?: "udp_custom") }
    var udpPortStr by remember(initial) { mutableStateOf((initial?.udpConfig?.udpPort ?: 41234).toString()) }
    var portHopping by remember(initial) { mutableStateOf(initial?.udpConfig?.portHopping ?: "41234-41300") }
    var intervalStr by remember(initial) { mutableStateOf((initial?.udpConfig?.intervalSec ?: 15).toString()) }
    var bufferKbStr by remember(initial) { mutableStateOf((initial?.udpConfig?.bufferKb ?: 256).toString()) }
    var mtuStr by remember(initial) { mutableStateOf((initial?.udpConfig?.mtu ?: 1400).toString()) }
    var obfsEnabled by remember(initial) { mutableStateOf(initial?.let { it.udpConfig.obfsType != "none" && it.udpConfig.obfsPassword.isNotBlank() } ?: false) }
    var obfsPassword by remember(initial) { mutableStateOf(initial?.udpConfig?.obfsPassword ?: "") }
    var upMbpsStr by remember(initial) { mutableStateOf((initial?.udpConfig?.upMbps ?: 30).toString()) }
    var downMbpsStr by remember(initial) { mutableStateOf((initial?.udpConfig?.downMbps ?: 100).toString()) }
    var dnsUdpForward by remember(initial) { mutableStateOf(initial?.udpConfig?.dnsUdpForward ?: true) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Paramètres Serveur" else "Serveur UDP de l'App / Custom") },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 460.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = {
                        val hex = (100000 + Random.nextInt(899999)).toString()
                        username = "yb-udp-$hex"
                        password = "YB${Random.nextInt(1000, 9999)}x${Random.nextInt(10, 99)}"
                        if (defaultAppHost.isNotBlank() && serverHost.isBlank()) {
                            serverHost = defaultAppHost
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Générer User / Mot de passe UDP", fontSize = 12.sp)
                }

                Text("Mode de connexion (séparé)", fontSize = 12.sp, color = Color(0xFF94A3B8))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    val modes = buildList {
                        add("udp_custom" to "UDP App (Custom)")
                        add("ssh_payload" to "SSH seul")
                        if (initial?.protocolMode == "ssh_udp") {
                            add("ssh_udp" to "SSH + UDP")
                        }
                    }
                    modes.forEach { (m, title) ->
                        FilterChip(
                            selected = protocolMode == m,
                            onClick = { protocolMode = m },
                            label = { Text(title, fontSize = 11.sp) }
                        )
                    }
                }

                OutlinedTextField(value = label, onValueChange = { label = it }, label = { Text("Nom du serveur") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = serverHost, onValueChange = { serverHost = it }, label = { Text("Adresse du serveur (Host / IP)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("Nom d'utilisateur SSH / UDP") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Mot de passe") }, singleLine = true, modifier = Modifier.fillMaxWidth())

                Text("Paramètres UDP", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF38BDF8))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = udpPortStr, onValueChange = { udpPortStr = it }, label = { Text("Port UDP") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = sshPortStr, onValueChange = { sshPortStr = it }, label = { Text("Port SSH") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = portHopping, onValueChange = { portHopping = it }, label = { Text("Port-Hopping UDP (ex: 20000-50000)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = intervalStr, onValueChange = { intervalStr = it }, label = { Text("Intervalle (s)") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = bufferKbStr, onValueChange = { bufferKbStr = it }, label = { Text("Buffer (Ko)") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = mtuStr, onValueChange = { mtuStr = it }, label = { Text("MTU") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = upMbpsStr, onValueChange = { upMbpsStr = it }, label = { Text("Up Mbps") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = downMbpsStr, onValueChange = { downMbpsStr = it }, label = { Text("Down Mbps") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                SettingRow("Obfuscation Salamander UDP", obfsEnabled) { obfsEnabled = it }
                if (obfsEnabled) {
                    OutlinedTextField(value = obfsPassword, onValueChange = { obfsPassword = it }, label = { Text("Clé / Mot de passe Obfs") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                SettingRow("DNS via UDP protégé", dnsUdpForward) { dnsUdpForward = it }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val cfg = UdpTunnelConfig(
                        enabled = protocolMode != "ssh_payload",
                        protocolMode = protocolMode,
                        udpPort = (udpPortStr.toIntOrNull() ?: 41234).coerceIn(1, 65535),
                        portHopping = portHopping.trim().ifBlank { "41234-41300" },
                        obfsType = if (obfsEnabled) "salamander" else "none",
                        obfsPassword = obfsPassword.trim(),
                        intervalSec = (intervalStr.toIntOrNull() ?: 15).coerceIn(1, 120),
                        bufferKb = (bufferKbStr.toIntOrNull() ?: 256).coerceIn(32, 4096),
                        mtu = (mtuStr.toIntOrNull() ?: 1400).coerceIn(512, 1500),
                        upMbps = (upMbpsStr.toIntOrNull() ?: 30).coerceIn(1, 1000),
                        downMbps = (downMbpsStr.toIntOrNull() ?: 100).coerceIn(1, 2000),
                        badVpnPort = 7300,
                        dnsUdpForward = dnsUdpForward
                    )
                    onSave(
                        label,
                        serverHost,
                        username,
                        password,
                        (sshPortStr.toIntOrNull() ?: 80).coerceIn(1, 65535),
                        protocolMode,
                        cfg
                    )
                },
                enabled = serverHost.isNotBlank() && username.isNotBlank() && password.isNotBlank()
            ) { Text("Enregistrer") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Annuler") }
        }
    )
}

@Composable
private fun SettingRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, fontSize = 14.sp, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

private fun flagCodeToEmoji(rawCode: String): String {
    val clean = rawCode.trim().uppercase(Locale.US)
    if (clean.length != 2 || !clean[0].isLetter() || !clean[1].isLetter()) return "🌐"
    return when (clean) {
        "XD", "XX" -> "🌍"
        else -> {
            val first = Character.codePointAt(clean, 0) - 'A'.code + 0x1F1E6
            val second = Character.codePointAt(clean, 1) - 'A'.code + 0x1F1E6
            String(Character.toChars(first)) + String(Character.toChars(second))
        }
    }
}
