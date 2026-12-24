package dev.lingualedger.client

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

private fun Context.fetch(file: String): HttpURLConnection =
    (URL("$site/download/$file").openConnection() as HttpURLConnection).apply { connectTimeout = 20_000; readTimeout = 60_000 }

fun Context.findUpdate(): String? {
    val newest = fetch("android.json").run {
        if (responseCode != 200) return null
        JSONObject(inputStream.bufferedReader().use { it.readText() })
    }
    val here = packageManager.getPackageInfo(packageName, 0).longVersionCode
    return newest.getString("version").takeIf { newest.getLong("code") > here }
}

/** Android itself refuses an update that was not signed with the same key as this app. */
fun Context.installUpdate() {
    val installer = packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(packageName)
        if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val id = installer.createSession(params)
    installer.openSession(id).use { session ->
        try {
            session.openWrite("app", 0, -1).use { out -> fetch("Lingua-Ledger.apk").inputStream.use { it.copyTo(out) }; session.fsync(out) }
        } catch (problem: Exception) {
            session.abandon()
            throw problem
        }
        val told = PendingIntent.getBroadcast(this, id, Intent(this, Installed::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        session.commit(told.intentSender)
    }
}

/** The first update asks. Android may let later ones through by themselves. */
class Installed : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, 0) != PackageInstaller.STATUS_PENDING_USER_ACTION) return
        intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}
