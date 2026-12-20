# Guide : Votre propre serveur VLESS WebSocket indépendant (24h/24)

Ce dossier (`deploy/vless-ws/`) contient tout ce qu'il faut pour héberger votre propre WebSocket VLESS (compatible Xray, v2rayNG, YoungBoy VPN).

> **Important (routage `firebaseremoteconfig.googleapis.com`)**
> `firebaseremoteconfig.googleapis.com` passe par le réseau Google Front End : il route **uniquement** les domaines hébergés chez Google (**Google Cloud Run**, Firebase, App Engine, AI Studio — ex. `*.run.app`).
> Il ne route **pas** vers un VPS classique ni vers Railway.
> Pour un VPS ou Railway, utilisez **Cloudflare** (proxy orange activé) comme façade + votre SNI.

---

## Option 1 — Google Cloud Run (le plus proche de `kratos_Tares`, compatible `firebaseremoteconfig.googleapis.com`)

1. Ouvrez **Google Cloud Shell** (`https://shell.cloud.google.com`) dans votre projet Google Cloud et activez **Cloud Run** (facturation activée pour profiter du quota gratuit mensuel).
2. Clonez votre dépôt (ou envoyez le dossier `deploy/vless-ws/`) puis lancez cette commande avec les réglages **anti-déconnexion** (`--timeout=3600` = 1 heure au lieu de 5 min par défaut) :
   ```bash
   UUID=$(cat /proc/sys/kernel/random/uuid)
   echo "VOTRE UUID : $UUID"
   gcloud run deploy mon-vless-ws \
     --source ./deploy/vless-ws \
     --region europe-west2 \
     --allow-unauthenticated \
     --timeout=3600 \
     --concurrency=250 \
     --cpu=1 \
     --memory=512Mi \
     --min-instances=0 \
     --max-instances=3 \
     --session-affinity \
     --set-env-vars VLESS_WS_PATH=/ybws,VLESS_UUID=$UUID
   ```
   > Astuce : utilisez `--min-instances=1` (peut engendrer un léger coût hors quota gratuit) pour supprimer totalement les réveils à froid. Régions proches recommandées : `europe-west2` (Londres), `europe-west9` (Paris), `europe-west1` (Belgique) ou `africa-south1` (Johannesburg).
3. Cloud Run vous donne une URL du type `https://mon-vless-ws-xxxx.europe-west2.run.app`.
4. Dans **YoungBoy VPN → Mes Configs → VLESS WebSocket**, renseignez :
   - **Adresse** : `firebaseremoteconfig.googleapis.com`
   - **Port** : `443`
   - **SNI** : `ws.batch.com` (ou votre SNI zéro-rated)
   - **Host WebSocket** : `mon-vless-ws-xxxx.europe-west1.run.app` (sans `https://`)
   - **Chemin** : `/ybws`
   - **UUID** : `VOTRE_UUID`
5. Cliquez sur **Tester le WebSocket** pour confirmer `101 Switching Protocols`, puis **Copier JSON Client**.

---

## Option 2 — VPS Ubuntu / Debian en 1 commande (débit maximal, 100 % sous votre contrôle)

1. Prenez un VPS Ubuntu 22.04/24.04 (Oracle Cloud Always Free, Contabo, Hetzner, DigitalOcean…).
2. Ajoutez un enregistrement DNS `A` (ex. `vpn.mondomaine.com`) pointant vers l'IP du VPS (un sous-domaine gratuit DuckDNS ou un domaine Cloudflare fonctionne).
3. Envoyez `deploy/vless-ws/install-vps.sh` sur le VPS puis lancez :
   ```bash
   sudo bash install-vps.sh vpn.mondomaine.com /ybws
   ```
4. Le script installe Xray-core + Caddy (certificat HTTPS automatique) et affiche directement votre `vless://`, votre UUID et vos réglages.
5. **Pour utiliser un SNI / bug host :** activez le proxy orange sur **Cloudflare** (mode SSL/TLS : **Full**), puis dans **Mes Configs → VLESS WebSocket** :
   - **Adresse** : une IP / hôte Cloudflare (ou votre bug host)
   - **SNI** : votre SNI
   - **Host WebSocket** : `vpn.mondomaine.com`
   - **Chemin** : `/ybws`

---

## Option 3 — Railway (sans commande Linux)

Vous pouvez aussi déployer directement le dossier `deploy/vless-ws/` (son `Dockerfile` est détecté automatiquement) ou ce dépôt complet (voir `RAILWAY_DEPLOY.md`) en définissant :
- `VLESS_WS_PATH=/ybws`
- `VLESS_UUID=<votre UUID>`
