package hev.htproxy

/**
 * Pont JNI vers hev-socks5-tunnel (https://github.com/heiher/hev-socks5-tunnel).
 *
 * Le nom de package / de classe est imposé par la bibliothèque native : elle enregistre ses
 * fonctions avec RegisterNatives sur « hev/htproxy/TProxyService ». Ne pas renommer
 * (ni obfusquer : voir proguard-rules.pro).
 *
 * SIGNATURES : elles doivent correspondre EXACTEMENT à la table native_methods de hev-jni.c, sinon
 * RegisterNatives échoue (NoSuchMethodError) et Android abort() le processus. Version actuelle d'upstream :
 *   TProxyStartService (Ljava/lang/String;I)Z
 *   TProxyStopService  ()Z
 *   TProxyIsRunning    ()Z
 *   TProxyGetStats     ()[J
 * Une lib plus ancienne déclare Start/Stop en `V` (void) et n'a pas IsRunning : NativeSignatureGuard
 * détecte la différence avant le chargement. Épingler le tag hev (HEV_TAG) pour rester cohérent.
 */
object TProxyService {
    init {
        System.loadLibrary("hev-socks5-tunnel")
    }

    /** Lance la boucle tun2socks dans un thread natif et rend la main aussitôt. */
    @JvmStatic
    external fun TProxyStartService(configPath: String, fd: Int): Boolean

    /** Arrête la boucle et attend la fin du thread natif. */
    @JvmStatic
    external fun TProxyStopService(): Boolean

    @JvmStatic
    external fun TProxyIsRunning(): Boolean

    /** [tx paquets, tx octets, rx paquets, rx octets] vus par tun2socks. */
    @JvmStatic
    external fun TProxyGetStats(): LongArray
}
