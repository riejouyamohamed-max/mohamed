# Prompt à fournir à l'IA de développement — Récepteur UDP de suivi des comptes (bot Telegram + panel web)

> Copie tout ce document tel quel dans ton IA de développement. Il contient le contexte du dépôt, le protocole **exact**
> envoyé par l'application Android (déjà implémenté côté app), et les critères d'acceptation.

---

## 1. Contexte du dépôt

Backend Node/TypeScript (Express), démarré par `server.ts` (qui lance aussi un sous-processus FastAPI `app/main.py`) :

- `server_engine.ts` : assemble tout ; `/api/state` renvoie déjà `vpn_connections: vpnTelemetry.listConnections(u)`.
- `vpn_engine.ts` : `VpnTelemetryStore` (Map **en mémoire**, clé `sessionId`), `mountVpnRoutes()` dont
  `POST /api/vpn/connect-telemetry` (**exige un token de login** via `requireAuth`), `GET /api/vpn/connections`.
- `telegram_bot.ts` : `TelegramBotBridge` (commandes du bot, `mountRoutes(app, requireAuth, requireAdmin, requireStaff)`).
- `youngboy_module.ts` : `YoungBoyManager` (création/gestion des comptes SSH, quotas, `authenticateCredentials`).
- `postgres_store.ts` / `app/storage.py` : persistance. Panel web : `index.html`, `app/static/*`, `src/App.tsx`.
- Déploiement : `Dockerfile`, `railway.json` (`node dist/server.js`, port `PORT`).

### Problèmes actuels à résoudre
1. Un compte SSH utilisé avec un fichier `.npvs` / `.dark` (profil « offline », **sans login**) n'apparaît **jamais** comme connecté.
2. La télémétrie est perdue à chaque redémarrage (Map en mémoire).
3. Aucun récepteur UDP : impossible de savoir en quasi temps réel si un compte est réellement en ligne.
4. Le bot Telegram et le panel web n'affichent aucun statut de connexion par compte.

## 2. Objectif

Ajouter un **récepteur UDP** (avec **repli HTTPS**) qui reçoit des « heartbeats » signés envoyés par l'application, détermine
**quel compte est connecté, depuis quel appareil / IP / serveur**, et expose ce statut :
- dans le **bot Telegram** (commandes + notifications),
- dans le **panel web** (onglet « Connexions » + pastille sur chaque compte).

Le VPN ne doit **jamais** dépendre de ce récepteur : si le serveur est down, l'app continue de fonctionner.

## 3. Protocole (fixé, déjà implémenté dans l'app — ne PAS le modifier)

### 3.1 Datagramme UDP (texte UTF-8, un seul datagramme ≤ 512 octets)

```
YB1|user|tsMs|seq|sessionId|status|platform|engine|rxBytes|txBytes|pingMs|host|appVersion|hmacHex
```

| Champ | Type | Détail |
|---|---|---|
| `YB1` | const | version du protocole (rejeter tout autre préfixe) |
| `user` | string ≤ 64 | identifiant du compte (jamais de `|`) |
| `tsMs` | int | horloge de l'appareil, millisecondes Unix |
| `seq` | int | croissant par appareil (base = secondes Unix au lancement) |
| `sessionId` | string ≤ 36 | UUID de session de connexion |
| `status` | enum | `connected` \| `reconnecting` \| `disconnected` |
| `platform` | enum | `android` (ios/desktop à venir) |
| `engine` | enum | `ssh` \| `hysteria` |
| `rxBytes`, `txBytes` | int ≥ 0 | octets cumulés de la session |
| `pingMs` | int | −1 si inconnu |
| `host` | string | hôte/endpoint réellement utilisé (ex. `m.batch.com`) |
| `appVersion` | string | ex. `2.0.0` |
| `hmacHex` | 64 hex | HMAC-SHA256 en minuscules |

**Signature** : `hmacHex = HMAC-SHA256(clé = secret du compte, message = tout le texte AVANT le dernier « | »)` (UTF-8).

**Secret du compte et identité :**
- Profil SSH : `user` = identifiant SSH, `secret` = **mot de passe SSH** du compte (le serveur le connaît car c'est lui qui crée les comptes).
- Profil Hysteria : `secret` = chaîne `auth` complète ; `user` = partie avant `:` de `auth` si elle contient `:`,
  sinon `hy-` + 10 premiers hex de `SHA-256(auth)`. Prévoir une table `hysteria_accounts` (auth, label, propriétaire, expiration)
  alimentée par le panel, et un lookup par `user`.

**Accusé (optionnel mais à implémenter)** : réponse UDP à l'expéditeur, uniquement si le paquet est **valide** :
`YB1R|<seq>|OK|<serverTimeMs>` (toujours plus court que la requête → pas d'amplification). Paquet invalide : **aucune réponse**.

### 3.2 Repli HTTPS (pour hébergeurs sans UDP entrant : Railway, Render, etc.)

`POST /api/vpn/heartbeat` — `Content-Type: text/plain` — **corps = exactement la même ligne** `YB1|…|hmacHex`.
Pas d'authentification par token : la signature HMAC suffit. Réponse `200 {"ok":true,"serverTime":…}` si valide, `401` sinon,
`429` si trop de requêtes. L'app l'utilise automatiquement quand elle ne reçoit pas d'accusé UDP (au plus 1 fois / 30 s).

### 3.3 Cadence de l'application
- Toutes les ~10 s tant que le tunnel n'est pas `DISCONNECTED`.
- Un dernier paquet `status=disconnected` à l'arrêt (au mieux, perdu si le téléphone perd le réseau).
- `status=reconnecting` tant qu'Internet ne passe pas réellement à travers le tunnel (l'app le vérifie elle-même).

### 3.4 Vecteur de test (à reproduire dans un test unitaire)

- secret : `MotDePasseSSH123`
- ligne complète valide :

```
YB1|danaelssh-usrsak3upr|1765459200000|1765459200|7f3c1e2a-5b6d-4c8e-9a10-2b3c4d5e6f70|connected|android|ssh|1048576|524288|87|m.batch.com|2.0.0|be37c7078f0ff6ccff88bcebd80a51a059b60342a62c16c3e30c12a67bbf51c8
```
- `hy-` : `SHA-256("monAuthHysteria")[:10]` = `9f21579165` → user `hy-9f21579165`.

## 4. Travail demandé côté serveur

### 4.1 Nouveau module `udp_tracker.ts`
- `dgram.createSocket('udp4')` (+ `udp6` si dispo), bind `TRACKING_UDP_BIND` (défaut `0.0.0.0`) / `TRACKING_UDP_PORT` (défaut `47999`),
  activable via `TRACKING_UDP_ENABLED` (défaut `true`). Gérer `error` sans faire tomber le process (ex. `EADDRINUSE` → log + continuer en HTTP seul).
- Fonction pure exportée `parseAndVerify(line, lookupSecret, nowMs)` utilisée **à la fois** par l'UDP et par `/api/vpn/heartbeat`.
- Validation stricte : préfixe `YB1`, 14 champs exactement, tailles max, enums, entiers bornés, `|` interdit dans les champs.
- **HMAC** comparé avec `crypto.timingSafeEqual`. Jamais de secret dans les logs.
- **Anti-rejeu** : `|tsMs − now| ≤ 10 min` ; `seq` strictement supérieur au dernier vu pour `(user, sessionId)` (tolérer un léger désordre UDP :
  accepter `seq ≥ dernier − 3` mais ne pas régresser le statut).
- **Limitation de débit** : par IP source (≈ 20 paquets/s, burst 40) et par compte (≈ 1 paquet/s soutenu) ; au-delà : drop silencieux.
- Paquets non authentifiés : **ignorés sans réponse**, compteur de métriques `invalid_total`.

### 4.2 Présence persistante : `PresenceStore`
(remplace/étend `VpnTelemetryStore`, en gardant `listConnections()` compatible avec `/api/state`)
- Clé = **compte** (`user`) ; chaque compte a N sessions (`sessionId`) : plateforme, engine, host, rx/tx, ping, IP source du datagramme
  (= IP publique réelle du client), `firstSeenAt`, `lastSeenAt`, `connectedAt`.
- **Statut calculé** : `online` si `now − lastSeenAt ≤ 35 s` et dernier `status=connected` ; `reconnecting` si `status=reconnecting` ou
  35–120 s sans signal ; `offline` sinon ou si `disconnected`. Constantes en env (`PRESENCE_ONLINE_SEC`, `PRESENCE_STALE_SEC`).
- **Persistance** : fichier JSON dans `/app/data` (snapshot toutes les 30 s + à l'arrêt) ou table Postgres si `postgres_store.ts` est actif.
  Historique des 200 derniers événements par compte : `connected`, `disconnected`, `ip_changed`, `host_changed`, `multi_device`.
- **Multi-appareils** : nombre de sessions `online` simultanées par compte ; si > `MAX_DEVICES_PER_ACCOUNT` (env, défaut 2) → événement
  `multi_device` + alerte (compte probablement partagé).
- Un compte inconnu (`lookupSecret` renvoie `null`) ou expiré/désactivé → rejeté (et compté).
- Nettoyage : sessions > 24 h sans signal supprimées ; mémoire bornée (≤ 5000 sessions).

### 4.3 Routes HTTP
- `POST /api/vpn/heartbeat` (voir §3.2), sans `requireAuth`, avec rate-limit.
- `GET /api/vpn/presence` (`requireAuth`) : admin = tous les comptes ; utilisateur = les siens. Champs : `user`, `label`, `status`,
  `lastSeenAt`, `connectedSince`, `sessions[]`, `rxBytes`, `txBytes`, `pingMs`, `host`, `sourceIp`, `platform`, `engine`, `appVersion`.
- `GET /api/vpn/presence/:user` + `.../history`.
- Ajouter `presence` à la réponse de `/api/state` (en plus de `vpn_connections`, inchangé).
- Garder `POST /api/vpn/connect-telemetry` fonctionnel (les utilisateurs connectés au panel) et **fusionner** ses données dans `PresenceStore`.

### 4.4 Bot Telegram (`telegram_bot.ts`)
Respecter le système de permissions existant (`requireStaff`/propriétaire du compte). Messages en français, HTML/Markdown comme le reste du bot.
- `/online` : liste des comptes en ligne (🟢 `user` · plateforme · serveur · ↓/↑ cumulés · ping · depuis X min), triés par durée, pagination si > 20.
- `/status <compte>` : 🟢 en ligne / 🟡 reconnexion / 🔴 hors ligne ; dernière activité, nombre d'appareils, IP source, hôte, version, trafic de la session, historique court.
- `/who` : résumé chiffré (en ligne / total / multi-appareils).
- Boutons inline : « 🔄 Actualiser », « 📜 Historique », « 🔕/🔔 Notifications ».
- **Notifications** (activables par compte/utilisateur, anti-spam : au plus 1 message / compte / 5 min, regroupement des reconnexions) :
  connexion, déconnexion prolongée (> 2 min), changement d'IP, multi-appareils.
- Dans le message de création d'un compte et dans la liste des comptes : ajouter le statut (« ⚪ jamais connecté » / « 🟢 en ligne »).

### 4.5 Panel web
- Nouvel onglet **« Connexions »** : compteurs (en ligne / reconnexion / hors ligne / total), tableau temps réel
  (pastille colorée, compte, plateforme, engine, hôte, IP, ping, ↓/↑, durée de session, dernier signal) ; filtres et recherche ;
  tiroir de détail avec l'historique ; rafraîchissement auto toutes les 5 s (réutiliser le mécanisme existant : `/api/state` ou le WebSocket).
- Pastille de statut à côté de chaque compte dans la liste des comptes.
- Bouton « Copier la config de suivi » qui affiche l'hôte/port UDP à saisir dans l'app (Paramètres → Suivi du compte).

### 4.6 Configuration / déploiement
- Variables : `TRACKING_UDP_ENABLED`, `TRACKING_UDP_BIND`, `TRACKING_UDP_PORT`, `PRESENCE_ONLINE_SEC`, `PRESENCE_STALE_SEC`,
  `MAX_DEVICES_PER_ACCOUNT`, `PRESENCE_RETENTION_DAYS` (défaut 30). Les ajouter à `.env.example`.
- `Dockerfile` : `EXPOSE 47999/udp`. Documenter `docker run -p 47999:47999/udp …` et `ufw allow 47999/udp`.
- ⚠️ **Railway et Render n'acceptent pas le trafic UDP entrant** : sur ces hébergeurs seul le repli HTTPS `/api/vpn/heartbeat` fonctionnera
  (comportement attendu, l'app bascule seule). Pour l'UDP, héberger sur un VPS (Oracle/Hetzner/…), Fly.io, ou Termux (voir `README_TERMUX.md`).
  Ajouter une section README qui explique ça.

## 5. Contraintes
- Ne casser aucune route existante ; TypeScript strict ; aucune dépendance lourde (utiliser `dgram` et `crypto` natifs).
- Jamais de mot de passe ni de HMAC dans les logs ; IP conservées `PRESENCE_RETENTION_DAYS` jours puis purgées.
- Code testable : `parseAndVerify` et `PresenceStore` sans effets de bord réseau.

## 6. Tests et critères d'acceptation
1. Test unitaire avec le vecteur §3.4 : accepté ; un caractère modifié → rejeté ; `ts` à +11 min → rejeté ; `seq` rejoué → ignoré.
2. Script `scripts/send_heartbeat.py` (à créer) qui envoie un paquet valide (secret passé en argument) :

```python
import hmac, hashlib, socket, sys, time, uuid
user, secret, host, port = sys.argv[1:5]
f = ["YB1", user, str(int(time.time()*1000)), str(int(time.time())), str(uuid.uuid4()), "connected",
     "android", "ssh", "0", "0", "50", "m.batch.com", "2.0.0"]
base = "|".join(f)
line = base + "|" + hmac.new(secret.encode(), base.encode(), hashlib.sha256).hexdigest()
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(2)
s.sendto(line.encode(), (host, int(port)))
try: print(s.recvfrom(256)[0].decode())
except socket.timeout: print("pas d'accusé")
```

3. Après l'envoi : `/online` (Telegram) et l'onglet « Connexions » (panel) montrent le compte 🟢 en moins de 5 s ; sans nouveau paquet pendant
   35 s il passe 🟡 puis 🔴 ; un paquet `disconnected` le passe 🔴 immédiatement.
4. Redémarrage du serveur : l'historique et les derniers états sont rechargés.
5. Avec l'UDP bloqué (Railway), l'app envoie en HTTPS et le compte apparaît quand même (≤ 30 s).
6. Flood de 10 000 paquets invalides : CPU stable, aucune réponse, serveur toujours réactif.

## 7. Côté application (déjà fait, pour information)
Android : onglet **Paramètres → Suivi du compte** (activer, hôte du récepteur — vide = hôte de l'URL du serveur —, port UDP, défaut `47999`).
Le suivi tourne dans un thread séparé : il n'attend jamais le serveur et n'empêche jamais le VPN de transporter le trafic.
