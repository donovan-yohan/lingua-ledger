package dev.lingualedger.client

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

class App : Application()

val main = Handler(Looper.getMainLooper())
val Context.site: String get() = getString(R.string.site)

fun Context.openOutside(uri: Uri) {
    if (uri.scheme != "https" && uri.scheme != "http") return
    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** Starts over, or Android shows whichever settings page was left open last. */
fun Context.openSettings(page: String) = startActivity(
    Intent(page, Uri.parse("package:$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
)

/** Lingua Ledger itself. Anywhere else opens in the browser, so only the site can reach [Bridge]. */
@SuppressLint("SetJavaScriptEnabled")
fun page(context: Context, onLost: () -> Unit = {}): WebView = WebView(context).apply {
    setBackgroundColor(Color.TRANSPARENT)
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    addJavascriptInterface(Bridge(context, this), "LedgerPhone")
    webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val ours = Uri.parse(context.site)
            if (request.url.scheme == ours.scheme && request.url.authority == ours.authority) return false
            context.openOutside(request.url)
            return true
        }
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) onLost()
        }
    }
}

fun WebView.tell(event: String, detail: Any?) {
    val value = JSONObject().put("detail", detail ?: JSONObject.NULL)
    main.post { evaluateJavascript("window.dispatchEvent(new CustomEvent('$event', $value))", null) }
}

/** What the site can ask of this phone. src/lib/phone.ts is the other side. */
class Bridge(private val context: Context, private val web: WebView) {
    @JavascriptInterface
    fun call(id: String, command: String, text: String) {
        thread {
            val answer = JSONObject().put("id", id)
            runCatching { run(command, JSONObject(text)) }
                .onSuccess { answer.put("value", it ?: JSONObject.NULL) }
                .onFailure { answer.put("error", it.message ?: "That did not work.") }
            web.tell("ledger-answer", answer)
        }
    }

    private fun run(command: String, given: JSONObject): Any? = when (command) {
        "list" -> JSONArray(context.launchable().map { (id, name) -> JSONObject().put("id", "app:$id").put("name", name) })
        "watch" -> {
            context.picked = given.getJSONArray("ids").let { ids -> (0 until ids.length()).map(ids::getString) }
                .filter { it.startsWith("app:") }.map { it.removePrefix("app:") }.toSet()
            if (context.picked.isNotEmpty()) context.keepTime() else Timer.current?.rest()
        }
        "wake" -> { context.keepTime(); Timer.current?.openIfLost() }
        "ready" -> Timer.current?.ready = true
        "access" -> JSONObject().put("usage", context.maySeeUse()).put("notifications", context.mayNotify())
        "allowUsage" -> context.openSettings(Settings.ACTION_USAGE_ACCESS_SETTINGS)
        "appInfo" -> context.openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        "allowNotifications" -> main.post { (context as? Main)?.askToNotify() }.let { null }
        "offer" -> Timer.current?.offer(given.getString("name"))
        "hide" -> Timer.current?.withdraw()
        "timer" -> Timer.current?.show(given.optJSONObject("timer"))
        "openBrowser" -> Uri.parse(given.getString("url")).takeIf { it.authority == Uri.parse(context.site).authority }?.let(context::openOutside)
        "findUpdate" -> context.findUpdate()
        "installUpdate" -> context.installUpdate()
        else -> error("This app is too old for that.")
    }.let { if (it is Unit) null else it }
}

fun Context.mayNotify(): Boolean =
    Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
