package dev.lingualedger.client

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.window.OnBackInvokedDispatcher

class Main : Activity() {
    private lateinit var web: WebView
    private lateinit var lost: View
    private var failed = false
    private var choosing: ValueCallback<Array<Uri>>? = null

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        web = page(this) { failed = true; lost.visibility = View.VISIBLE; web.visibility = View.INVISIBLE; main.postDelayed(::retry, 5_000) }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                choosing?.onReceiveValue(null)
                choosing = callback
                val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                return runCatching { startActivityForResult(pick, FILE) }.onFailure { choosing = null }.isSuccess
            }
            override fun onProgressChanged(view: WebView, progress: Int) {
                if (progress == 100 && !failed) { lost.visibility = View.GONE; web.visibility = View.VISIBLE }
            }
        }
        web.setDownloadListener { url, agent, disposition, type, _ ->
            val name = URLUtil.guessFileName(url, disposition, type)
            val request = DownloadManager.Request(Uri.parse(url)).setTitle(name)
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "").addRequestHeader("User-Agent", agent)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            getSystemService(DownloadManager::class.java).enqueue(request)
        }
        lost = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            visibility = View.GONE
            addView(TextView(context).apply { text = "Can't reach Lingua Ledger."; textSize = 17f; setPadding(0, 0, 0, 40) }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
            addView(Button(context).apply { text = "Try again"; isAllCaps = false; setOnClickListener { retry() } }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        }
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.ground))
            addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(lost, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            setOnApplyWindowInsetsListener { view, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val room = insets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.ime() or android.view.WindowInsets.Type.displayCutout())
                    view.setPadding(room.left, room.top, room.right, room.bottom)
                }
                insets
            }
        })
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::goBack)
        web.loadUrl(site)
    }

    private fun retry() { if (failed) { failed = false; web.loadUrl(site) } }
    private fun goBack() { if (web.canGoBack()) web.goBack() else moveTaskToBack(true) }
    @Deprecated("Used before Android 13") override fun onBackPressed() = goBack()

    fun askToNotify() { if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1) }
    override fun onRequestPermissionsResult(code: Int, names: Array<String>, results: IntArray) = allowedMore()

    private fun allowedMore() { web.tell("ledger-access", null); Timer.current?.showAgain() }

    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        super.onActivityResult(code, result, data)
        if (code == FILE) { choosing?.onReceiveValue(data?.data?.let { arrayOf(it) }); choosing = null }
    }

    override fun onResume() { super.onResume(); web.onResume(); allowedMore() }
    override fun onPause() { web.onPause(); CookieManager.getInstance().flush(); super.onPause() }
    override fun onDestroy() { web.destroy(); super.onDestroy() }

    private companion object { const val FILE = 7 }
}
