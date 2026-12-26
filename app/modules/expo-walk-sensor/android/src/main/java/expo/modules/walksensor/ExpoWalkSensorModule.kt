package expo.modules.walksensor

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.SystemClock
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.Serializable
import java.time.Duration
import java.time.Instant
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/**
 * issue 284 背景散步（只讀，不寫入任何健康資料）：
 * - readStepCounter：手機內建計步器（TYPE_STEP_COUNTER）開機後的累計步數，以及這次開機的時間（判斷重開機）。
 *   只讀一次就取消監聽，不常駐、幾乎不耗電；開始散步與回家各讀一次相減就是這趟的步數。
 * - Health Connect：散步時段內全部來源（含手錶）的步數、距離彙總，以及每 10 分鐘的步數（找最後有步數的時間）。
 * 需實機驗證：各廠牌計步器註冊後是否馬上回報目前值、Health Connect 授權流程與資料延遲。
 */
class ExpoWalkSensorModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private val hcPerms = setOf(
    HealthPermission.getReadPermission(StepsRecord::class),
    HealthPermission.getReadPermission(DistanceRecord::class),
  )
  private var permLauncher: AppContextActivityResultLauncher<HashSet<String>, Set<String>>? = null

  /** 把 Health Connect 的權限請求包成 Expo 的 activity result contract */
  private class HealthPermissionContract : AppContextActivityResultContract<HashSet<String>, Set<String>> {
    private val inner = PermissionController.createRequestPermissionResultContract()
    override fun createIntent(context: Context, input: HashSet<String>): Intent = inner.createIntent(context, input)
    override fun parseResult(input: HashSet<String>, resultCode: Int, intent: Intent?): Set<String> = inner.parseResult(resultCode, intent)
  }

  private fun client(): HealthConnectClient? =
    if (HealthConnectClient.getSdkStatus(ctx) == HealthConnectClient.SDK_AVAILABLE) runCatching { HealthConnectClient.getOrCreate(ctx) }.getOrNull() else null

  private suspend fun granted(c: HealthConnectClient): Boolean =
    runCatching { c.permissionController.getGrantedPermissions().containsAll(hcPerms) }.getOrDefault(false)

  private fun hasActivityPermission(): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
      ctx.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

  private suspend fun readCounter(): Map<String, Double>? {
    if (!hasActivityPermission()) return null
    val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return null
    val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return null
    val count = withTimeoutOrNull(4_000) {
      suspendCancellableCoroutine<Float> { cont ->
        val listener = object : SensorEventListener {
          override fun onSensorChanged(event: SensorEvent) {
            sm.unregisterListener(this)
            if (cont.isActive) cont.resume(event.values[0])
          }
          override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }
        sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL)
        cont.invokeOnCancellation { sm.unregisterListener(listener) }
      }
    } ?: return null
    val bootAt = System.currentTimeMillis() - SystemClock.elapsedRealtime()
    return mapOf("count" to count.toDouble(), "bootAt" to bootAt.toDouble())
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoWalkSensor")

    RegisterActivityContracts {
      permLauncher = registerForActivityResult(HealthPermissionContract())
    }

    /** 有沒有內建計步器（不需要權限） */
    Function("hasStepCounter") {
      val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      sm?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null
    }

    /** 讀一次累計步數；沒有計步器、沒有「體能活動」權限或 4 秒內沒回報都是 null */
    AsyncFunction("readStepCounter") Coroutine { ->
      readCounter()
    }

    /** Health Connect 狀態：available／update（要更新 Health Connect）／unavailable */
    Function("healthStatus") {
      when (HealthConnectClient.getSdkStatus(ctx)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "unavailable"
      }
    }

    AsyncFunction("healthGranted") Coroutine { ->
      val c = client() ?: return@Coroutine false
      granted(c)
    }

    /** 跳出 Health Connect 的授權畫面；回傳是否步數、距離都允許了 */
    AsyncFunction("requestHealth") Coroutine { ->
      val c = client() ?: return@Coroutine false
      if (granted(c)) return@Coroutine true
      val launcher = permLauncher ?: return@Coroutine false
      val result = runCatching { launcher.launch(HashSet(hcPerms)) }.getOrDefault(emptySet())
      result.containsAll(hcPerms)
    }

    /**
     * 讀 [start, end]（epoch 毫秒）的彙總：steps、meters（讀不到是 null）、lastStepAt（最後一個有步數的 10 分鐘區段結束時間）。
     * 沒有授權回傳 null。
     */
    AsyncFunction("healthRead") Coroutine { start: Double, end: Double ->
      val c = client() ?: return@Coroutine null
      if (!granted(c)) return@Coroutine null
      val range = TimeRangeFilter.between(Instant.ofEpochMilli(start.toLong()), Instant.ofEpochMilli(end.toLong()))
      runCatching {
        val total = c.aggregate(AggregateRequest(metrics = setOf(StepsRecord.COUNT_TOTAL, DistanceRecord.DISTANCE_TOTAL), timeRangeFilter = range))
        val slices = c.aggregateGroupByDuration(
          AggregateGroupByDurationRequest(metrics = setOf(StepsRecord.COUNT_TOTAL), timeRangeFilter = range, timeRangeSlicer = Duration.ofMinutes(10))
        )
        val last = slices.filter { (it.result[StepsRecord.COUNT_TOTAL] ?: 0L) > 0L }.maxOfOrNull { it.endTime.toEpochMilli() }
        mapOf(
          "steps" to total[StepsRecord.COUNT_TOTAL]?.toDouble(),
          "meters" to total[DistanceRecord.DISTANCE_TOTAL]?.inMeters,
          "lastStepAt" to last?.toDouble(),
        )
      }.getOrNull()
    }
  }
}
