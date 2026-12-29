package expo.modules.appfunctions

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ＃111-B 讓手機 AI 使用來人：App 端的橋接（快照、收件匣、存取紀錄）。
 * registered＝這個 APK 有沒有用建置旗標打包 AppFunctionService（lairen.appFunctions=true）；
 * 沒有打包時 App 不寫快照，設定頁顯示「這個版本還沒有接上手機 AI」。
 */
class ExpoAppFunctionsModule : Module() {
  private val ctx get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("ExpoAppFunctions")

    Constants(
      "registered" to BuildConfig.LAIREN_APP_FUNCTIONS,
      "sdk" to Build.VERSION.SDK_INT,
    )

    AsyncFunction("writeSnapshot") { json: String -> AppFnStore.writeSnapshot(ctx, json) }
    AsyncFunction("takeInbox") { AppFnStore.takeInbox(ctx) }
    AsyncFunction("takeLog") { AppFnStore.takeLog(ctx) }
  }
}
