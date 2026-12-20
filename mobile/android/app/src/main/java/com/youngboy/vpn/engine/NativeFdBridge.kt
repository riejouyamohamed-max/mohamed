package com.youngboy.vpn.engine

object NativeFdBridge {
    @Volatile
    private var loaded: Boolean = false

    init {
        loaded = runCatching {
            System.loadLibrary("ybfdpass")
            true
        }.getOrDefault(false)
    }

    fun isAvailable(): Boolean = loaded

    external fun sendFd(sockFd: Int, fdToPass: Int): Int
}
