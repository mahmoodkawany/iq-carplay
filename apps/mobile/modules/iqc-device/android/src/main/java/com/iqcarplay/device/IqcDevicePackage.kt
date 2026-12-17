package com.iqcarplay.device

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/** Runs when the Android application starts, before React Native: installs the crash recorder. */
class IqcDevicePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> {
    return listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application?) {
        if (application != null) CrashLog.install(application)
      }
    })
  }
}
