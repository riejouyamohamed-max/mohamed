package com.youngboy.vpn

import android.app.Application
import com.youngboy.vpn.engine.TunnelLog

class YoungBoyApp : Application() {
    override fun onCreate() {
        super.onCreate()
        TunnelLog.init(this)
        CrashReporter.install(this)
    }
}
