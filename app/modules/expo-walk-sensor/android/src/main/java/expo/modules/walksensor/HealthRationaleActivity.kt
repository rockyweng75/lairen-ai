package expo.modules.walksensor

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/** Health Connect 的「為什麼需要這些權限」：打開 App 內的隱私權政策後關閉自己 */
class HealthRationaleActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val view = Intent(Intent.ACTION_VIEW, Uri.parse("lairen://legal/privacy"))
      .setPackage(packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { startActivity(view) }
    finish()
  }
}
