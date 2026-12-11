package expo.modules.landiscovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.util.ArrayDeque

/**
 * issue 105-B：用 Android NsdManager 找家裡網路上的同步中繼（DNS-SD `_lairen._tcp`）。
 * - 搜尋 timeoutMs 毫秒後停止，回傳 [{ name, host, port, txt }]；host 只回 IPv4
 * - 解析（resolve）一次只做一個（Android 13 以前同時解析會失敗），用佇列依序處理
 * - 搜尋期間持有 MulticastLock（部分手機沒有它收不到 mDNS 回應）
 * - 結果交給 JS 端 foundRelays() 過濾（只收私有網段、代號格式正確的）
 * 需實機驗證：各廠牌手機、NAS 用 host 網路廣播。
 */
class ExpoLanDiscoveryModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private val main = Handler(Looper.getMainLooper())

  /** Android 14 起改用 hostAddresses；之前只有 host */
  @Suppress("DEPRECATION")
  private fun ipv4Of(info: NsdServiceInfo): String? =
    if (Build.VERSION.SDK_INT >= 34) info.hostAddresses.firstOrNull { it is Inet4Address }?.hostAddress
    else (info.host as? Inet4Address)?.hostAddress

  /** resolveService 在 Android 14 標為過時，但所有版本都能用（新 API 需 34 以上） */
  @Suppress("DEPRECATION")
  private fun resolveCompat(nsd: NsdManager, info: NsdServiceInfo, listener: NsdManager.ResolveListener) = nsd.resolveService(info, listener)

  override fun definition() = ModuleDefinition {
    Name("ExpoLanDiscovery")

    AsyncFunction("discover") { type: String, timeoutMs: Int, promise: Promise ->
      val nsd = ctx.getSystemService(Context.NSD_SERVICE) as NsdManager
      val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      val lock = wifi.createMulticastLock("lairen-discovery").apply { setReferenceCounted(false); acquire() }
      val found = mutableListOf<Map<String, Any?>>()
      val queue = ArrayDeque<NsdServiceInfo>()
      var resolving = false
      var finished = false

      fun resolveNext() {
        if (finished || resolving) return
        val next = queue.pollFirst() ?: return
        resolving = true
        resolveCompat(nsd, next, object : NsdManager.ResolveListener {
          override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {
            main.post { resolving = false; resolveNext() }
          }
          override fun onServiceResolved(info: NsdServiceInfo) {
            main.post {
              val host = ipv4Of(info)
              val txt = info.attributes.mapValues { (_, v) -> v?.toString(Charsets.UTF_8) ?: "" }
              if (host != null) found.add(mapOf("name" to info.serviceName, "host" to host, "port" to info.port, "txt" to txt))
              resolving = false
              resolveNext()
            }
          }
        })
      }

      val listener = object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(serviceType: String) {}
        override fun onDiscoveryStopped(serviceType: String) {}
        override fun onServiceFound(info: NsdServiceInfo) { main.post { queue.addLast(info); resolveNext() } }
        override fun onServiceLost(info: NsdServiceInfo) {}
        override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
          main.post {
            if (finished) return@post
            finished = true
            if (lock.isHeld) lock.release()
            promise.reject("ERR_DISCOVERY", "無法搜尋家裡網路（$errorCode）", null)
          }
        }
        override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
      }

      main.post {
        try {
          nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
          finished = true
          if (lock.isHeld) lock.release()
          promise.reject("ERR_DISCOVERY", e.message ?: "無法搜尋家裡網路", e)
          return@post
        }
        main.postDelayed({
          if (finished) return@postDelayed
          finished = true
          try { nsd.stopServiceDiscovery(listener) } catch (_: Exception) {}
          if (lock.isHeld) lock.release()
          promise.resolve(found.toList())
        }, timeoutMs.toLong().coerceIn(1000, 15000))
      }
    }
  }
}
