# Notes de version — YoungBoy Engine

Date : 13 décembre 2026

## Base utilisée
- Archive principale : `youngboy-engine-fixed_8.zip` (environ 6,4 Mo).
- Archive complémentaire : `youngboy-engine-complete (2).zip` (environ 370 Ko).
- L'archive principale contient le client Hysteria 1/2, tun2socks natif, le suivi de session et l'interface UDP déjà plus avancée.
- Le petit projet contient un moteur `YBUDPv1` / `YBFWD` propre à YoungBoy. Ce protocole n'est pas équivalent au protocole ZiVPN : il n'a donc pas été injecté dans le client Hysteria et n'est pas présenté comme compatible ZiVPN.

## Changements appliqués
1. Android : la reconnexion SSH et Hysteria est plafonnée à 10 tentatives consécutives. Le compteur repart à zéro seulement après que le watchdog a confirmé que l'Internet passe réellement dans le tunnel.
2. Android : ajout du nettoyage du tunnel lorsque l'autorisation VPN est révoquée par Android (`onRevoke`).
3. iOS : après une perte réseau, la reconnexion tente jusqu'à 10 cycles sur les hôtes de secours. Si tous échouent, le provider annule proprement le tunnel au lieu de rester dans un état de reconnexion indéfini.
4. Le suivi existant Android (heartbeat UDP signé avec repli HTTPS, état, hôte, moteur et compteurs de trafic) est conservé.

## ZiVPN — limites de compatibilité
La documentation publique ZiVPN décrit :
- des configurations importables/exportables au format `.ziv`, QR code ou texte chiffré ;
- un mode UDP et un serveur UDP personnalisé ;
- un serveur personnalisé basé sur Hysteria selon la documentation d'aide ;
- des paramètres de configuration, mais elle ne publie pas une spécification complète du protocole client/serveur ni la signification normative de tous les champs `Sender Counter` / `Receiver Counter` visibles dans la capture.

En conséquence, ce projet conserve son implémentation Hysteria 1/2 actuelle. Il ne prétend pas importer ou parler le protocole ZiVPN natif. Une compatibilité exacte nécessiterait une spécification publique officielle ou un protocole serveur que vous êtes autorisé à utiliser.

## Vérifications
- Intégrité de l'archive ZIP et CRC : vérifiés.
- Présence des deux chemins de reconnexion Android/iOS et du nettoyage Android : vérifiée statiquement.
- Compilation Android/iOS : non exécutée dans cet environnement (aucun Gradle wrapper/Gradle installé et aucun environnement Xcode disponible). Il faut lancer le workflow CI avant de distribuer un APK/IPA.
