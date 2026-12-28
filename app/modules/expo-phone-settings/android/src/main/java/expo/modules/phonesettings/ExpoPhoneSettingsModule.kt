package expo.modules.phonesettings

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.NotificationManager
import android.app.admin.DevicePolicyManager
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.provider.Telephony
import android.telecom.TelecomManager
import android.view.accessibility.AccessibilityManager
import java.security.MessageDigest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.location.LocationManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.view.inputmethod.InputMethodManager
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

/**
 * #289 手機設定小幫手（只在使用者問到時讀一次，不常駐、不在背景執行）：
 * - getState：讀目前設定，讀不到的項目不放（判斷與文字在 @home/shared phoneCheck）
 * - 直接調：音量（不需權限）、勿擾（勿擾權限）、亮度與自動旋轉（修改系統設定）、手電筒、跳出輸入法選單
 * - openPanel：飛航模式、Wi‑Fi、藍牙、字級、顏色、省電、定位、儲存空間等一般 App 不能改的，開系統設定頁
 * 讀到的狀態不存檔、不送出。需實機驗證：各廠牌的亮度最大值、灰階設定鍵、輸入法語言、設定頁路徑。
 */
class ExpoPhoneSettingsModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private var torchOn: Boolean? = null
  private var torchCallback: CameraManager.TorchCallback? = null

  private fun audio() = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private fun notif() = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  private fun camera() = ctx.getSystemService(Context.CAMERA_SERVICE) as CameraManager

  private fun flashCameraId(): String? = runCatching {
    val cm = camera()
    cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
  }.getOrNull()

  private fun ratio(v: Int, max: Int): Double = if (max <= 0) 0.0 else (v.toDouble() / max).coerceIn(0.0, 1.0)

  /** 手電筒狀態只能用 callback 得知：註冊後系統會馬上回報目前狀態 */
  private fun watchTorch() {
    if (torchCallback != null) return
    val cb = object : CameraManager.TorchCallback() {
      override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
        if (cameraId == flashCameraId()) torchOn = enabled
      }
      override fun onTorchModeUnavailable(cameraId: String) {}
    }
    runCatching { camera().registerTorchCallback(cb, Handler(Looper.getMainLooper())) }.onSuccess { torchCallback = cb }
  }

  /** 亮度最大值：多數手機 255，部分廠牌（例如小米）是 2047 或 4095，讀系統設定值 */
  private fun brightnessMax(): Int = runCatching {
    val res = android.content.res.Resources.getSystem()
    val id = res.getIdentifier("config_screenBrightnessSettingMaximum", "integer", "android")
    if (id != 0) res.getInteger(id) else 255
  }.getOrDefault(255).takeIf { it > 0 } ?: 255

  private fun secureInt(key: String): Int? = runCatching { Settings.Secure.getInt(ctx.contentResolver, key) }.getOrNull()

  private fun readState(): Map<String, Any?> {
    val out = mutableMapOf<String, Any?>()
    val am = audio()
    runCatching {
      out["ringVolume"] = ratio(am.getStreamVolume(AudioManager.STREAM_RING), am.getStreamMaxVolume(AudioManager.STREAM_RING))
      out["mediaVolume"] = ratio(am.getStreamVolume(AudioManager.STREAM_MUSIC), am.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
      out["ringerMode"] = when (am.ringerMode) {
        AudioManager.RINGER_MODE_SILENT -> "silent"
        AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
        else -> "normal"
      }
    }
    runCatching {
      val f = notif().currentInterruptionFilter
      out["dnd"] = f != NotificationManager.INTERRUPTION_FILTER_ALL && f != NotificationManager.INTERRUPTION_FILTER_UNKNOWN
    }
    val cr = ctx.contentResolver
    runCatching {
      out["autoBrightness"] = Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
      out["brightness"] = ratio(Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS), brightnessMax())
    }
    runCatching { out["autoRotate"] = Settings.System.getInt(cr, Settings.System.ACCELEROMETER_ROTATION) == 1 }
    runCatching { out["fontScale"] = ctx.resources.configuration.fontScale.toDouble() }
    runCatching {
      val outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      val bt = outs.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
          (Build.VERSION.SDK_INT >= 31 && (it.type == AudioDeviceInfo.TYPE_BLE_HEADSET || it.type == AudioDeviceInfo.TYPE_BLE_SPEAKER))
      }
      val wired = outs.firstOrNull { it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it.type == AudioDeviceInfo.TYPE_USB_HEADSET }
      out["audioOutput"] = when { bt != null -> "bluetooth"; wired != null -> "wired"; else -> "speaker" }
      out["audioDeviceName"] = bt?.productName?.toString()
    }
    runCatching { out["airplane"] = Settings.Global.getInt(cr, Settings.Global.AIRPLANE_MODE_ON) == 1 }
    runCatching {
      val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val caps = cm.getNetworkCapabilities(cm.activeNetwork)
      out["online"] = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }
    runCatching { out["wifi"] = (ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).isWifiEnabled }
    runCatching { out["mobile"] = Settings.Global.getInt(cr, "mobile_data") == 1 }
    runCatching { out["powerSave"] = (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager).isPowerSaveMode }
    torchOn?.let { out["torch"] = it }
    runCatching {
      val imm = ctx.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
      val id = Settings.Secure.getString(cr, Settings.Secure.DEFAULT_INPUT_METHOD)
      if (id != null) {
        out["keyboardId"] = id
        imm.inputMethodList.firstOrNull { it.id == id }?.let { out["keyboardLabel"] = it.loadLabel(ctx.packageManager).toString() }
      }
      val sub = imm.currentInputMethodSubtype
      val tag = if (Build.VERSION.SDK_INT >= 24) sub?.languageTag?.takeIf { it.isNotEmpty() } else null
      @Suppress("DEPRECATION")
      (tag ?: sub?.locale?.takeIf { it.isNotEmpty() })?.let { out["keyboardLocale"] = it.replace('-', '_') }
    }
    // 灰階：色彩校正開著且模式是單色（0）；色彩反轉。部分廠牌用自己的設定鍵，讀不到就不列
    secureInt("accessibility_display_daltonizer_enabled")?.let { enabled ->
      out["grayscale"] = enabled == 1 && (secureInt("accessibility_display_daltonizer") ?: -1) == 0
    }
    secureInt("accessibility_display_inversion_enabled")?.let { out["inversion"] = it == 1 }
    runCatching {
      val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      out["location"] = if (Build.VERSION.SDK_INT >= 28) lm.isLocationEnabled else lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
    }
    runCatching { out["freeBytes"] = StatFs(Environment.getDataDirectory().path).availableBytes.toDouble() }
    out["canWriteSettings"] = Settings.System.canWrite(ctx)
    out["canDnd"] = runCatching { notif().isNotificationPolicyAccessGranted }.getOrDefault(false)
    return out
  }

  private fun start(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    return try {
      if (activity != null) activity.startActivity(intent) else ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (e: ActivityNotFoundException) {
      false
    } catch (e: SecurityException) {
      false
    }
  }

  private fun panelIntent(kind: String): Intent? = when (kind) {
    "internet" -> Intent(if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_INTERNET_CONNECTIVITY else Settings.ACTION_WIRELESS_SETTINGS)
    "wifi" -> Intent(if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS)
    "bluetooth" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
    "display", "font" -> Intent(Settings.ACTION_DISPLAY_SETTINGS)
    "dnd" -> Intent("android.settings.ZEN_MODE_SETTINGS")
    "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
    "battery" -> Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
    "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
    "storage" -> Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
    "sound" -> Intent(Settings.ACTION_SOUND_SETTINGS)
    "keyboard" -> Intent(Settings.ACTION_INPUT_METHOD_SETTINGS)
    "writeSettings" -> Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${ctx.packageName}"))
    "dndAccess" -> Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
    // #292 可疑權限健檢
    "developer" -> Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
    "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
    "unknownSources" -> Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
    "privacy" -> Intent(Settings.ACTION_PRIVACY_SETTINGS)
    "defaultApps" -> Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)
    "deviceAdmin" -> Intent().setClassName("com.android.settings", "com.android.settings.DeviceAdminSettings")
    "notificationAccess" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    else -> null
  }

  /** 找不到該設定頁時的退路 */
  private fun fallback(kind: String): Intent = when (kind) {
    "dnd" -> Intent(Settings.ACTION_SOUND_SETTINGS)
    "font" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
    "developer", "deviceAdmin" -> Intent(Settings.ACTION_SECURITY_SETTINGS)
    "privacy", "overlay", "unknownSources", "defaultApps", "notificationAccess" -> Intent(Settings.ACTION_APPLICATION_SETTINGS)
    else -> Intent(Settings.ACTION_SETTINGS)
  }

  // ── #292 可疑權限健檢：只讀拿了危險權限的 App（不申請 QUERY_ALL_PACKAGES，靠 <queries> 看得到這幾類） ──

  /** 一個 App 的名稱、安裝來源、安裝日期、簽章雜湊；看不到（套件可見性）時只給套件名稱 */
  private fun appInfo(pkg: String): Map<String, Any?> {
    val pm = ctx.packageManager
    return try {
      val ai = pm.getApplicationInfo(pkg, 0)
      val pi = if (Build.VERSION.SDK_INT >= 28) pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES) else @Suppress("DEPRECATION") pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES)
      val installer = runCatching {
        if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(pkg).installingPackageName else @Suppress("DEPRECATION") pm.getInstallerPackageName(pkg)
      }.getOrNull()
      val signer = if (Build.VERSION.SDK_INT >= 28) pi.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }?.firstOrNull() else @Suppress("DEPRECATION") pi.signatures?.firstOrNull()
      val cert = signer?.let { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString("") { b -> "%02x".format(b) } }
      mapOf(
        "pkg" to pkg,
        "label" to pm.getApplicationLabel(ai).toString(),
        "installer" to installer,
        "system" to ((ai.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0),
        "installedAt" to pi.firstInstallTime.toDouble(),
        "cert" to cert,
      )
    } catch (e: Exception) {
      mapOf("pkg" to pkg, "label" to pkg, "installer" to null, "system" to false, "installedAt" to null, "cert" to null)
    }
  }

  private fun readSecurity(): Map<String, Any?> {
    val out = mutableMapOf<String, Any?>()
    runCatching {
      val am = ctx.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
      val pkgs = am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK).mapNotNull { it.resolveInfo?.serviceInfo?.packageName }.toMutableSet()
      // 服務列表看不到的（套件可見性）用設定值補上
      Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)?.split(':')?.mapNotNull { it.substringBefore('/').takeIf { p -> p.isNotBlank() } }?.let { pkgs.addAll(it) }
      out["accessibility"] = pkgs.filter { it != ctx.packageName }.map { appInfo(it) }
    }
    runCatching {
      val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
      out["admins"] = (dpm.activeAdmins ?: emptyList()).map { it.packageName }.distinct().map { appInfo(it) }
    }
    runCatching { out["sms"] = Telephony.Sms.getDefaultSmsPackage(ctx)?.let { appInfo(it) } }
    runCatching { out["dialer"] = (ctx.getSystemService(Context.TELECOM_SERVICE) as TelecomManager).defaultDialerPackage?.let { appInfo(it) } }
    runCatching { out["adb"] = Settings.Global.getInt(ctx.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1 }
    runCatching { out["devOptions"] = Settings.Global.getInt(ctx.contentResolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1 }
    // 通知存取：不是公開 API，新版 Android 可能讀不到（讀不到就不給，畫面改引導）
    runCatching {
      Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners")?.let { v ->
        out["notification"] = v.split(':').mapNotNull { it.substringBefore('/').takeIf { p -> p.isNotBlank() } }.distinct().filter { it != ctx.packageName }.map { appInfo(it) }
      }
    }
    return out
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoPhoneSettings")

    OnCreate { watchTorch() }
    OnDestroy { torchCallback?.let { runCatching { camera().unregisterTorchCallback(it) } }; torchCallback = null }

    AsyncFunction("getState") { readState() }

    AsyncFunction("setVolume") { ring: Double, media: Double, ringerMode: String? ->
      val am = audio()
      try {
        when (ringerMode) {
          "normal" -> am.ringerMode = AudioManager.RINGER_MODE_NORMAL
          "vibrate" -> am.ringerMode = AudioManager.RINGER_MODE_VIBRATE
          "silent" -> am.ringerMode = AudioManager.RINGER_MODE_SILENT
        }
      } catch (e: SecurityException) {
        // 從勿擾的靜音切回需要勿擾權限：音量照樣調
      }
      runCatching {
        if (ringerMode != "silent" && ringerMode != "vibrate") {
          am.setStreamVolume(AudioManager.STREAM_RING, (ring * am.getStreamMaxVolume(AudioManager.STREAM_RING)).roundToInt(), 0)
        }
        am.setStreamVolume(AudioManager.STREAM_MUSIC, (media * am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)).roundToInt(), 0)
      }.isSuccess
    }

    AsyncFunction("setDnd") { on: Boolean ->
      val nm = notif()
      if (!nm.isNotificationPolicyAccessGranted) return@AsyncFunction false
      runCatching { nm.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL) }.isSuccess
    }

    AsyncFunction("setBrightness") { value: Double, auto: Boolean ->
      if (!Settings.System.canWrite(ctx)) return@AsyncFunction false
      val cr = ctx.contentResolver
      runCatching {
        Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, if (auto) Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC else Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
        if (!auto) Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS, (value.coerceIn(0.0, 1.0) * brightnessMax()).roundToInt())
      }.isSuccess
    }

    AsyncFunction("setAutoRotate") { on: Boolean ->
      if (!Settings.System.canWrite(ctx)) return@AsyncFunction false
      runCatching { Settings.System.putInt(ctx.contentResolver, Settings.System.ACCELEROMETER_ROTATION, if (on) 1 else 0) }.isSuccess
    }

    AsyncFunction("setTorch") { on: Boolean ->
      val id = flashCameraId() ?: return@AsyncFunction false
      // 相機被別的 App 用著時會失敗
      runCatching { camera().setTorchMode(id, on) }.onSuccess { torchOn = on }.isSuccess
    }

    // 輸入法選單要在主執行緒、App 在前景時叫出
    AsyncFunction("showInputPicker") {
      runCatching { (ctx.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showInputMethodPicker() }.isSuccess
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getSecurityState") { readSecurity() }

    Function("openAppInfo") { pkg: String ->
      start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")))
    }

    Function("openPanel") { kind: String ->
      val intent = panelIntent(kind) ?: return@Function false
      start(intent) || start(fallback(kind))
    }
  }
}
