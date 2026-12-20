# Guide de Compilation & Déploiement Mobile — YoungBoy VPN (Android & iOS)

Ce dépôt contient les **projets sources natifs complets** pour **Android (`/mobile/android`)** et **iOS (`/mobile/ios`)**, directement connectés à l'API sécurisée du serveur Node.js (`/api/vpn/*`), à la sélection intelligente des serveurs Danael et au bot Telegram.

> **Important (environnement cloud vs SDK natifs)** : La compilation binaire d'un `.apk`/`.aab` nécessite Android Studio / Android SDK + JDK 17, et la compilation d'un `.ipa` iOS nécessite macOS + Xcode + un compte Apple Developer. Ces SDK ne sont pas présents dans le conteneur Linux du serveur web : suivez les étapes ci-dessous sur votre poste de build pour signer et distribuer les binaires.

---

## 1. Architecture Mobile

### Android (`/mobile/android`)
- **Langage & UI** : Kotlin + Jetpack Compose Material 3 (`MainActivity.kt`, `VpnViewModel.kt`).
- **Tunnel VPN natif** : `YoungBoyVpnService.kt` (`android.net.VpnService`) créant une interface TUN (`10.88.0.2/32`, routage `0.0.0.0/0`, DNS `1.1.1.1` / `8.8.8.8` avec pont DNS-over-SSH TCP pour bloquer les fuites DNS).
- **Moteur SSH-Payload natif** : `SshPayloadClient.kt` (JSch + `PayloadSocketFactory` personnalisée) injectant `[host]`, `[ua]`, `[crlf]`, appliquant `TCP_NODELAY` et buffers configurables (`SpeedBoostConfig`), protégeant le socket via `VpnService.protect()` et exposant un pont SOCKS5 local (`127.0.0.1:10808`).
- **Smart Server & Failover** : `SmartServerSelector.kt` classe les serveurs selon **55% débit réel (Mbps) + 25% stabilité/jitter + 20% latence** et bascule automatiquement sur les hôtes de secours (`m.batch.com`, `abessvpn.pagnol.xyz`, `www.peddygist.com`).
- **Stockage chiffré** : `EncryptedSecretStore.kt` (`EncryptedSharedPreferences` AES256-GCM / Android Keystore).
- **Imports supportés** : `.npvs`, `.dark`, `ybvpn://online/...`, `ybvpn://offline/...` via `ConfigImporter.kt`.

### iOS (`/mobile/ios`)
- **Langage & UI** : Swift 5.9 + SwiftUI (`ContentView.swift`, `VpnManager.swift`, `YoungBoyVPNApp.swift`).
- **Network Extension** : `PacketTunnelExtension/PacketTunnelProvider.swift` (`NEPacketTunnelProvider`) routant IPv4 + DNS-over-SSH sans fuite DNS, avec `NWPathMonitor` pour reprise automatique réseau.
- **Moteur SSH-Payload natif** : `Shared/SshPayloadEngine.swift` basé sur `Apple SwiftNIO` + `SwiftNIOSSH` (`HttpPayloadUpgradeHandler` + `NIOSSHHandler` + `TCP_NODELAY` / `SO_RCVBUF` / `SO_SNDBUF`).
- **Stockage chiffré** : `Shared/KeychainStore.swift` (iOS Keychain + App Group `group.com.youngboy.vpn`).

---

## 2. Compiler l'application Android (.APK / .AAB)

1. Installez **Android Studio (Ladybug ou plus récent)** avec **JDK 17** et **Android SDK API 35**.
2. Décompressez le projet téléchargé et ouvrez le dossier `mobile/android/` dans Android Studio.
3. Dans `mobile/android/app/build.gradle.kts`, remplacez `DEFAULT_API_URL` par l'URL HTTPS de votre serveur YoungBoy Engine déployé :
   ```kotlin
   buildConfigField("String", "DEFAULT_API_URL", "\"https://votre-domaine.up.railway.app\"")
   ```
4. Laissez Gradle synchroniser les dépendances (`androidx.security:security-crypto`, `okhttp3`, `com.github.mwiede:jsch`, Jetpack Compose).
5. **Générer un APK de test** :
   ```bash
   cd mobile/android
   ./gradlew assembleRelease
   ```
   (ou depuis Android Studio : *Build > Generate Signed Bundle / APK* pour signer un `.aab` Google Play).
6. **Permissions Android requises (déjà déclarées dans `AndroidManifest.xml`)** :
   - `INTERNET`, `ACCESS_NETWORK_STATE`
   - `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SYSTEM_EXEMPTED`, `BIND_VPN_SERVICE`
   - `POST_NOTIFICATIONS` (demandée au runtime sur Android 13+)

---

## 3. Compiler l'application iOS (.IPA / TestFlight / App Store)

1. Sur un **Mac avec Xcode 15+** et un compte **Apple Developer** actif :
2. Générez le projet Xcode via [XcodeGen](https://github.com/yonaskolb/XcodeGen) :
   ```bash
   brew install xcodegen
   cd mobile/ios
   xcodegen generate
   open YoungBoyVPN.xcodeproj
   ```
3. Dans Apple Developer Portal (*Certificates, Identifiers & Profiles*) :
   - Créez l'App Group **`group.com.youngboy.vpn`**.
   - Activez la capacité **Network Extensions (`packet-tunnel-provider`)** et **App Groups** sur les deux Bundle IDs :
     - `com.youngboy.vpn` (App principale)
     - `com.youngboy.vpn.PacketTunnelExtension` (Extension tunnel)
4. Dans Xcode (*Signing & Capabilities*), sélectionnez votre Team Apple pour les deux cibles (`YoungBoyVPN` et `PacketTunnelExtension`), et mettez à jour l'URL serveur par défaut dans `Shared/Models.swift` (`AppSettings.apiBaseUrl`).
5. Choisissez *Any iOS Device (arm64)* puis *Product > Archive* pour distribuer sur **TestFlight / App Store**.

---

## 4. Codes d'importation Online & Offline

- **Code Online (`ybvpn://online/...`)** : Signé en HMAC-SHA256 côté serveur (`SESSION_SECRET` / `DATA_KEY`), synchronisé via `POST /api/vpn/codes/resolve` avec contrôle d'expiration (4 jours) et isolation stricte Admin / Adjoint / Public.
- **Code Offline (`ybvpn://offline/...`)** : Contient de façon autonome les paramètres SSH, le payload HTTP, la liste des hôtes de secours (`fallbackHosts`) et les réglages `SpeedBoostConfig` pour connecter le téléphone sans accès préalable à l'API backend.
- **Bot Telegram** : `/create` génère automatiquement les deux codes + les boutons `.npvs` et `.dark`. `/code [id] [host]` permet de régénérer les codes sur demande.

---

## 5. Compilation automatique sur GitHub Actions (.APK & .IPA)

Le workflow prêt à l'emploi se trouve dans `.github/workflows/build-mobile.yml`.

1. Poussez ce projet sur un dépôt GitHub (`git push`), puis ouvrez l'onglet **Actions > Build YoungBoy VPN (Android APK & iOS IPA) > Run workflow**.
2. **Android (.apk) — Zéro configuration requise** :
   - Sans aucun secret, le workflow génère automatiquement un certificat Android avec `keytool` et produit **`YoungBoyVPN-release.apk`** (signé, optimisé et **installable directement** sur tout téléphone Android) ainsi que `YoungBoyVPN-debug.apk`.
   - *(Optionnel pour Play Store)* Vous pouvez fournir `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD` dans *Settings > Secrets > Actions*.
3. **iOS (.ipa) — Sans ou avec compte Apple Developer** :
   - **Sans compte payant (99 $/an)** : le workflow compile quand même **`YoungBoyVPN-unsigned.ipa`** automatiquement. Un identifiant Apple gratuit permet de tester l'interface sur votre iPhone pendant 7 jours via AltStore/Sideloadly, mais Apple bloque l'activation du tunnel VPN (`Network Extension`) sans compte Apple Developer payant (sauf iOS compatible TrollStore).
   - **Avec compte Apple Developer payant** : ajoutez `APPLE_CERTIFICATE_BASE64`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_PROVISIONING_APP_BASE64`, `APPLE_PROVISIONING_EXT_BASE64` et `APPLE_TEAM_ID` pour obtenir un `.ipa` signé avec les droits VPN complets.

