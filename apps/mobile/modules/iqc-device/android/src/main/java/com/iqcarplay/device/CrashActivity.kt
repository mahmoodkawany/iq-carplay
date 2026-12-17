package com.iqcarplay.device

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Process
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * Shown (in its own process) when the app hits an error it cannot recover from, so the
 * driver sees what happened instead of the app silently closing. Plain Android views only:
 * it must work even when React Native itself is what failed.
 */
class CrashActivity : Activity() {
  private lateinit var details: String

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    details = CrashLog.read(this) ?: "No details were recorded."

    val density = resources.displayMetrics.density
    fun px(dp: Int): Int = (dp * density).toInt()

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.parseColor("#030a26"))
      setPadding(px(20), px(36), px(20), px(20))
    }
    // keep content clear of the status and navigation bars (edge-to-edge on recent Android)
    root.setOnApplyWindowInsetsListener { view, insets ->
      @Suppress("DEPRECATION")
      view.setPadding(px(20), px(20) + insets.systemWindowInsetTop, px(20), px(16) + insets.systemWindowInsetBottom)
      insets
    }

    val title = TextView(this).apply {
      text = "حدث خطأ أثناء تشغيل التطبيق"
      setTextColor(Color.parseColor("#eef2ff"))
      textSize = 22f
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
    }
    val body = TextView(this).apply {
      text = "صوّر هذه الشاشة أو اضغط «مشاركة» وأرسل التفاصيل إلى الدعم.\nTake a screenshot or tap Share and send the details to support."
      setTextColor(Color.parseColor("#a3aed6"))
      textSize = 14f
      gravity = Gravity.CENTER
      setPadding(0, px(8), 0, px(14))
    }
    val detailsView = TextView(this).apply {
      text = details
      setTextColor(Color.parseColor("#fbbf24"))
      textSize = 12f
      typeface = Typeface.MONOSPACE
      setTextIsSelectable(true)
      textDirection = View.TEXT_DIRECTION_LTR
      textAlignment = View.TEXT_ALIGNMENT_VIEW_START
      layoutDirection = View.LAYOUT_DIRECTION_LTR
      setPadding(px(12), px(12), px(12), px(12))
    }
    val scroll = ScrollView(this).apply {
      setBackgroundColor(Color.parseColor("#0a1640"))
      addView(detailsView)
    }

    root.addView(title)
    root.addView(body)
    root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    root.addView(button("مشاركة التفاصيل  ·  Share", "#037cfd") { share() }, buttonParams(px(14)))
    root.addView(button("نسخ  ·  Copy", "#112058") { copy() }, buttonParams(px(8)))
    root.addView(button("إعادة فتح التطبيق  ·  Reopen", "#112058") { reopen() }, buttonParams(px(8)))
    setContentView(root)
  }

  private fun button(label: String, color: String, onClick: () -> Unit): Button =
    Button(this).apply {
      text = label
      isAllCaps = false
      textSize = 16f
      setTextColor(Color.WHITE)
      setBackgroundColor(Color.parseColor(color))
      minHeight = (56 * resources.displayMetrics.density).toInt()
      setOnClickListener { onClick() }
    }

  private fun buttonParams(top: Int) =
    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = top }

  private fun share() {
    val send = Intent(Intent.ACTION_SEND).apply {
      type = "text/plain"
      putExtra(Intent.EXTRA_SUBJECT, "IQ CarPlay error")
      putExtra(Intent.EXTRA_TEXT, details)
    }
    try {
      startActivity(Intent.createChooser(send, "IQ CarPlay"))
    } catch (e: Exception) {
      copy()
    }
  }

  private fun copy() {
    val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText("IQ CarPlay error", details))
    Toast.makeText(this, "تم النسخ · Copied", Toast.LENGTH_SHORT).show()
  }

  private fun reopen() {
    packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
      startActivity(launch)
    }
    finish()
    Process.killProcess(Process.myPid())
  }
}
