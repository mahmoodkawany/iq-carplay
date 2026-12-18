package com.iqcarplay.device.car

import android.content.Context

/** What was played in the car recently (media ids, newest first), for "Continue listening". */
internal object CarRecents {
  private const val PREFS = "iqc_car"
  private const val KEY = "recents"
  private const val MAX = 20

  fun list(context: Context): List<String> =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
      ?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()

  fun add(context: Context, id: String) {
    if (id.isBlank() || '\n' in id) return
    val next = (listOf(id) + list(context).filter { it != id }).take(MAX)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, next.joinToString("\n")).apply()
  }

  fun clear(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
  }
}
