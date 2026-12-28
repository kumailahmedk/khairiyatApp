package com.khairiyat.crash

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings

/** Settings screens of the phone that decide whether a closed app may ring. */
object PhoneSettings {
  // These makers stop closed apps unless "Autostart" is on. The names of their screens are not documented and can change.
  private val AUTOSTART_SCREENS = mapOf(
    listOf("itel", "tecno", "infinix", "transsion") to listOf(
      ComponentName("com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"),
      ComponentName("com.transsion.phonemanager", "com.itel.autobootmanager.activity.AutoBootMgrActivity")
    ),
    listOf("xiaomi", "redmi", "poco") to listOf(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
    listOf("oppo", "realme", "oneplus") to listOf(
      ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
      ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")
    ),
    listOf("vivo", "iqoo") to listOf(ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")),
    listOf("huawei", "honor") to listOf(ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"))
  )
  private fun screens() = AUTOSTART_SCREENS.entries.firstOrNull { (makers, _) ->
    makers.any { it in Build.MANUFACTURER.lowercase() || it in Build.BRAND.lowercase() }
  }?.value.orEmpty()

  fun hasAutostart() = screens().isNotEmpty()
  /** Opens the maker's own screen, or the app's page in Settings when that fails. */
  fun openAutostart(context: Context) {
    for (screen in screens()) if (open(context, Intent().setComponent(screen))) return
    open(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, appUri(context)))
  }

  fun canFillScreen(context: Context) =
    Build.VERSION.SDK_INT < 34 || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
  fun openFillScreen(context: Context) {
    if (Build.VERSION.SDK_INT >= 34) open(context, Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, appUri(context)))
  }

  private fun appUri(context: Context) = Uri.parse("package:" + context.packageName)
  private fun open(context: Context, intent: Intent) = runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
}
