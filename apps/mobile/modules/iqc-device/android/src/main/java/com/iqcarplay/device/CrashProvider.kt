package com.iqcarplay.device

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri

/**
 * Android creates content providers before Application.onCreate, so this is the earliest
 * point where app code runs: the crash recorder is installed here, and the reason the
 * previous run ended (crash, native crash, ANR) is read from Android's exit history.
 * It stores and serves no data.
 */
class CrashProvider : ContentProvider() {
  override fun onCreate(): Boolean {
    val ctx = context ?: return true
    try {
      CrashLog.install(ctx)
      CrashLog.watchActivities(ctx)
      CrashLog.checkPreviousExit(ctx)
    } catch (e: Throwable) {
      // diagnostics must never stop the app from starting
    }
    return true
  }

  override fun query(
    uri: Uri,
    projection: Array<String>?,
    selection: String?,
    selectionArgs: Array<String>?,
    sortOrder: String?
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0
}
