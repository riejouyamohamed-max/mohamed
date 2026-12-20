# UDP Request — YoungBoy VPN

## Interface ajoutée (Android)

L'onglet « UDP Request » reprend les paramètres du profil fourni :
- Type : Custom server
- Enable Binding : OFF par défaut
- Server IP / Server Port
- Username / Password
- Start Port / End Port
- Sender Counter / Receiver Counter
- Expire (YYYY-MM-DD)

Les valeurs d'exemple sont préremplies pour faciliter la saisie. Les profils sont enregistrés dans le stockage local chiffré existant via le modèle de profil.

## Limite importante

La fiche fournie ne décrit pas le format des paquets, la négociation, l'authentification réseau, le chiffrement, ni le comportement exact du serveur UDP Request. Ces champs ne suffisent donc pas à implémenter une connexion compatible. Pour éviter de faire croire que le tunnel fonctionne, l'application bloque volontairement le lancement de ce type de profil tant que le protocole serveur n'a pas été fourni/confirmé ; elle ne le convertit pas en SSH ou Hysteria.

## Vérification

L'archive et le contenu ZIP sont contrôlés. Une compilation Gradle Android n'a pas pu être lancée dans l'environnement de travail (Gradle/Wrapper absent). Le build GitHub Actions reste nécessaire avant installation sur téléphone.
