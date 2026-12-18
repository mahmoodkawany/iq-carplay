package com.iqcarplay.device.car

import android.content.Context
import android.content.pm.PackageManager

/**
 * Is the car moving? Only meaningful when the app itself runs on a car's screen (Android
 * Automotive OS, "Google built-in"): asks the car's CarUxRestrictionsManager whether
 * distraction optimisation is required, i.e. video and browsing must stop.
 *
 * Reflection instead of a compile-time dependency on the android.car library, so phone
 * builds never touch it. Anything unexpected counts as "restricted" (fail safe).
 * On a phone (Android Auto projects only the media tree) it returns null.
 */
internal object CarUxWatcher {
  private var manager: Any? = null

  fun isAutomotive(context: Context): Boolean =
    context.packageManager.hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE)

  /** null on phones; true while the car requires distraction optimisation (driving). */
  @Synchronized
  fun restricted(context: Context): Boolean? {
    if (!isAutomotive(context)) return null
    return try {
      val mgr = manager ?: connect(context).also { manager = it }
      val current = mgr.javaClass.getMethod("getCurrentCarUxRestrictions").invoke(mgr) ?: return true
      current.javaClass.getMethod("isRequiresDistractionOptimization").invoke(current) as? Boolean ?: true
    } catch (e: Throwable) {
      manager = null
      true
    }
  }

  private fun connect(context: Context): Any {
    val carClass = Class.forName("android.car.Car")
    val car = carClass.getMethod("createCar", Context::class.java).invoke(null, context.applicationContext)
      ?: throw IllegalStateException("no car service")
    return carClass.getMethod("getCarManager", String::class.java).invoke(car, "uxrestriction")
      ?: throw IllegalStateException("no ux restriction service")
  }
}
