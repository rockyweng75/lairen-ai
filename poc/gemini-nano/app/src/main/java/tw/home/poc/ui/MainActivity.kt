@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package tw.home.poc.ui

import android.content.Context
import android.content.Intent as AndroidIntent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONObject
import tw.home.poc.ai.DownloadEvent
import tw.home.poc.ai.EngineMode
import tw.home.poc.ai.EngineRouter
import tw.home.poc.ai.IntentParser
import tw.home.poc.ai.LocalGeminiEngine
import tw.home.poc.ai.LocalResult
import tw.home.poc.ai.LocalStatus
import tw.home.poc.ai.Prompts
import tw.home.poc.ai.RouteResult
import tw.home.poc.bench.BenchRunner
import tw.home.poc.bench.BenchSummary
import tw.home.poc.bench.CaseResult
import tw.home.poc.bench.TestCases

private val Green = Color(0xFF0F6B5C)
private val Blue = Color(0xFF1D5FA8)
private val Red = Color(0xFFB42318)
private val Muted = Color(0xFF5B625F)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = Green)) { App() }
        }
    }
}

@Composable
private fun App() {
    var usePreview by remember { mutableStateOf(false) }
    // 切換穩定版／預覽版模型時重建 client
    val engine = remember(usePreview) { LocalGeminiEngine(usePreview) }
    DisposableEffect(engine) { onDispose { engine.close() } }

    var status by remember { mutableStateOf<LocalStatus?>(null) }
    var modelName by remember { mutableStateOf("") }
    var tab by remember { mutableIntStateOf(0) }
    val tabs = listOf("裝置", "意圖", "影像", "批次")

    Scaffold(topBar = { TopAppBar(title = { Text("Gemini Nano 驗證") }) }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            TabRow(selectedTabIndex = tab) {
                tabs.forEachIndexed { i, t -> Tab(selected = tab == i, onClick = { tab = i }, text = { Text(t) }) }
            }
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                when (tab) {
                    0 -> DeviceTab(engine, usePreview, { usePreview = it; status = null; modelName = "" }, status, modelName,
                        onStatus = { s, n -> status = s; modelName = n })
                    1 -> IntentTab(engine, status)
                    2 -> ImageTab(engine, status)
                    3 -> BenchTab(engine, status, modelName)
                }
            }
        }
    }
}

/* ---------------- 裝置 ---------------- */

@Composable
private fun DeviceTab(
    engine: LocalGeminiEngine,
    usePreview: Boolean,
    onPreview: (Boolean) -> Unit,
    status: LocalStatus?,
    modelName: String,
    onStatus: (LocalStatus, String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var downloading by remember { mutableStateOf(false) }
    var dlText by remember { mutableStateOf("") }
    var total by remember { mutableStateOf(0L) }
    var done by remember { mutableStateOf(0L) }
    var warmupMs by remember { mutableStateOf<Long?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun refresh() = scope.launch {
        busy = true
        val s = engine.status()
        onStatus(s, if (s.usable) engine.baseModelName() else "")
        busy = false
    }

    Section("這支手機") {
        Kv("型號", "${Build.MANUFACTURER} ${Build.MODEL}")
        Kv("Android", "${Build.VERSION.RELEASE}（API ${Build.VERSION.SDK_INT}）")
        Kv("本機模型", status?.label ?: "尚未檢查", color = when {
            status == null -> Muted; status.usable -> Green; else -> Red
        })
        if (modelName.isNotEmpty()) Kv("模型版本", modelName)
    }

    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Switch(checked = usePreview, onCheckedChange = onPreview)
        Text("使用預覽版模型（Gemini Nano 4，需在 AICore 開啟開發者預覽）", fontSize = 13.sp)
    }

    Button(onClick = { refresh() }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
        Text(if (busy) "檢查中…" else "檢查本機模型")
    }

    if (status == LocalStatus.DOWNLOADABLE || downloading) {
        Button(
            onClick = {
                downloading = true
                scope.launch {
                    engine.download().collect { e ->
                        when (e) {
                            is DownloadEvent.Started -> { total = e.totalBytes; dlText = "開始下載（${mb(e.totalBytes)}）" }
                            is DownloadEvent.Progress -> { done = e.downloadedBytes; dlText = "已下載 ${mb(e.downloadedBytes)} / ${mb(total)}" }
                            DownloadEvent.Completed -> { dlText = "下載完成"; downloading = false; refresh() }
                            is DownloadEvent.Failed -> { dlText = "下載失敗：${e.message}"; downloading = false }
                        }
                    }
                }
            },
            enabled = !downloading,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("下載 Gemini Nano") }
        if (total > 0) LinearProgressIndicator(progress = { (done.toFloat() / total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth())
        if (dlText.isNotEmpty()) Text(dlText, fontSize = 13.sp, color = Muted)
    }

    if (status?.usable == true) {
        OutlinedButton(onClick = {
            scope.launch { warmupMs = runCatching { engine.warmup() }.getOrElse { -1 } }
        }, modifier = Modifier.fillMaxWidth()) { Text("暖機（載入模型到記憶體）") }
        warmupMs?.let { Text(if (it < 0) "暖機失敗" else "暖機耗時 $it ms", fontSize = 13.sp, color = Muted) }
    }

    if (status == LocalStatus.UNAVAILABLE) {
        Note("可能原因：機型不支援、bootloader 已解鎖，或 AICore 剛更新還沒取得設定（官方說明可能需數分鐘到數小時，重開機有時會加快）。這種情況 App 應自動改走雲端。")
    }
}

/* ---------------- 意圖 ---------------- */

@Composable
private fun IntentTab(engine: LocalGeminiEngine, status: LocalStatus?) {
    val scope = rememberCoroutineScope()
    val router = remember(engine) { EngineRouter(engine) }
    var mode by remember { mutableStateOf(EngineMode.AUTO) }
    var input by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<RouteResult?>(null) }
    var busy by remember { mutableStateOf(false) }
    val samples = remember { TestCases.all().map { it.input } }

    if (status == null) Note("請先到「裝置」分頁檢查本機模型。未檢查時視為不可用，會全部走雲端。")

    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        EngineMode.entries.forEach { m -> FilterChip(selected = mode == m, onClick = { mode = m }, label = { Text(m.label) }) }
    }
    OutlinedTextField(value = input, onValueChange = { input = it }, label = { Text("輸入一句話") }, modifier = Modifier.fillMaxWidth())
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        samples.take(8).forEach { s -> FilterChip(selected = false, onClick = { input = s }, label = { Text(s, fontSize = 12.sp) }) }
    }
    Button(
        onClick = {
            busy = true
            scope.launch {
                result = router.handle(input.trim(), mode, status ?: LocalStatus.UNAVAILABLE)
                busy = false
            }
        },
        enabled = input.isNotBlank() && !busy,
        modifier = Modifier.fillMaxWidth(),
    ) { Text(if (busy) "處理中…" else "送出") }

    when (val r = result) {
        is RouteResult.Local -> Section("本機 Gemini・${r.latencyMs} ms", Green) {
            Text(r.intent.summary(), fontWeight = FontWeight.Bold)
            Raw(r.raw)
        }
        is RouteResult.ToCloud -> Section("→ 改走雲端 Claude", Blue) {
            Text(r.reason)
            if (r.latencyMs > 0) Text("本機耗時 ${r.latencyMs} ms", fontSize = 12.sp, color = Muted)
            r.raw?.let { Raw(it) }
            Text("PoC 未串接雲端；正式版這裡會呼叫 Claude API，使用同一份意圖 schema。", fontSize = 12.sp, color = Muted)
        }
        is RouteResult.AskCloud -> Section("僅本機模式・需詢問使用者", Red) {
            Text(r.reason)
            Text("App 會顯示「要改用雲端回答嗎？」", fontSize = 12.sp, color = Muted)
        }
        null -> {}
    }
}

/* ---------------- 影像 ---------------- */

@Composable
private fun ImageTab(engine: LocalGeminiEngine, status: LocalStatus?) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var receipt by remember { mutableStateOf(true) }
    var bitmap by remember { mutableStateOf<Bitmap?>(null) }
    var result by remember { mutableStateOf<LocalResult?>(null) }
    var busy by remember { mutableStateOf(false) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) { bitmap = loadBitmap(ctx, uri); result = null }
    }

    if (status?.usable != true) Note("本機模型尚未可用，請先到「裝置」分頁檢查／下載。")

    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = receipt, onClick = { receipt = true; result = null }, label = { Text("收據／發票") })
        FilterChip(selected = !receipt, onClick = { receipt = false; result = null }, label = { Text("有效期限") })
    }
    OutlinedButton(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, modifier = Modifier.fillMaxWidth()) {
        Text(if (bitmap == null) "選擇照片" else "換一張照片")
    }
    bitmap?.let {
        Image(it.asImageBitmap(), contentDescription = "選擇的照片", modifier = Modifier.fillMaxWidth().heightIn(max = 260.dp))
        Text("送入尺寸 ${it.width}×${it.height}", fontSize = 12.sp, color = Muted)
    }
    Button(
        onClick = {
            val bmp = bitmap ?: return@Button
            busy = true
            scope.launch {
                result = engine.generateWithImage(bmp, if (receipt) Prompts.receiptInstruction() else Prompts.expiryInstruction())
                busy = false
            }
        },
        enabled = bitmap != null && status?.usable == true && !busy,
        modifier = Modifier.fillMaxWidth(),
    ) { Text(if (busy) "辨識中…" else "本機辨識") }

    result?.let { r ->
        if (!r.ok) Section("失敗・${r.latencyMs} ms", Red) { Text(r.error.orEmpty()) }
        else Section("本機 Gemini・${r.latencyMs} ms", Green) {
            val json = IntentParser.extractJson(r.text)
            val pretty = json?.let { runCatching { JSONObject(it).toString(2) }.getOrNull() }
            Text(if (pretty != null) "JSON 有效 ✓" else "JSON 無效 ✗", color = if (pretty != null) Green else Red, fontWeight = FontWeight.Bold)
            Raw(pretty ?: r.text)
            Text("請人工核對：商店、日期、總額、品項數是否正確，記在測試表。", fontSize = 12.sp, color = Muted)
        }
    }
}

/** 長邊縮到 1024px、軟體 bitmap（硬體 bitmap 無法讀像素） */
private fun loadBitmap(ctx: Context, uri: Uri): Bitmap? = runCatching {
    val src = ImageDecoder.createSource(ctx.contentResolver, uri)
    ImageDecoder.decodeBitmap(src) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val w = info.size.width; val h = info.size.height
        val scale = 1024f / maxOf(w, h)
        if (scale < 1f) decoder.setTargetSize((w * scale).toInt(), (h * scale).toInt())
    }
}.getOrNull()

/* ---------------- 批次 ---------------- */

@Composable
private fun BenchTab(engine: LocalGeminiEngine, status: LocalStatus?, modelName: String) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val cases = remember { TestCases.all() }
    val results = remember { mutableStateListOf<CaseResult>() }
    var summary by remember { mutableStateOf<BenchSummary?>(null) }
    var running by remember { mutableStateOf(false) }

    Note("共 ${cases.size} 題，涵蓋查庫存、採購、使用、丟棄、設備、雲端分析、無關問題。通過標準：意圖正確 ≥ 90%、JSON 有效 ≥ 95%、P90 延遲 ≤ 3 秒。")

    Button(
        onClick = {
            results.clear(); summary = null; running = true
            scope.launch {
                summary = BenchRunner.runAll(engine, cases) { _, r -> results += r }
                running = false
            }
        },
        enabled = status?.usable == true && !running,
        modifier = Modifier.fillMaxWidth(),
    ) { Text(if (running) "執行中 ${results.size}/${cases.size}…" else "執行全部測試") }
    if (running) LinearProgressIndicator(progress = { results.size.toFloat() / cases.size }, modifier = Modifier.fillMaxWidth())

    summary?.let { s ->
        Section(if (s.passed) "通過 ✓" else "未達標 ✗", if (s.passed) Green else Red) {
            Kv("意圖正確", "${s.intentOk}/${s.total}（${s.pct(s.intentOk, s.total)}）")
            Kv("JSON 有效", "${s.jsonValid}/${s.total}（${s.pct(s.jsonValid, s.total)}）")
            Kv("欄位正確", "${s.fieldsOk}/${s.fieldsChecked}（${s.pct(s.fieldsOk, s.fieldsChecked)}）")
            Kv("平均延遲", "${s.avgMs} ms")
            Kv("P90 延遲", "${s.p90Ms} ms")
            Kv("第一題延遲", "${s.firstMs} ms（含冷啟動）")
        }
        OutlinedButton(onClick = {
            val csv = BenchRunner.toCsv("${Build.MANUFACTURER} ${Build.MODEL}", modelName, results.toList())
            val send = AndroidIntent(AndroidIntent.ACTION_SEND).setType("text/csv").putExtra(AndroidIntent.EXTRA_TEXT, csv)
            ctx.startActivity(AndroidIntent.createChooser(send, "匯出測試結果"))
        }, modifier = Modifier.fillMaxWidth()) { Text("匯出 CSV") }
    }

    results.forEach { r ->
        val ok = r.intentOk && r.fieldsOk == r.fieldsChecked
        Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("${if (ok) "✓" else "✗"}  ${r.case.input}", fontWeight = FontWeight.Bold, color = if (ok) Green else Red)
                Text("${r.latencyMs} ms・欄位 ${r.fieldsOk}/${r.fieldsChecked}" + if (r.note.isNotEmpty()) "・${r.note}" else "", fontSize = 12.sp, color = Muted)
            }
        }
    }
}

/* ---------------- 共用元件 ---------------- */

@Composable
private fun Section(title: String, color: Color = Color(0xFF1C1F1E), content: @Composable () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, fontWeight = FontWeight.Bold, color = color, fontSize = 16.sp)
            content()
        }
    }
}

@Composable
private fun Kv(k: String, v: String, color: Color = Color(0xFF1C1F1E)) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(k, color = Muted, fontSize = 14.sp)
        Text(v, color = color, fontSize = 14.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun Raw(text: String) {
    Text(text, fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = Muted)
}

@Composable
private fun Note(text: String) {
    Text(text, fontSize = 13.sp, color = Muted)
}

private fun mb(b: Long) = "%.1f MB".format(b / 1_048_576.0)
