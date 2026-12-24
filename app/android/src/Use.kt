package dev.lingualedger.client

import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.Process

/** The apps the learner picked. Nothing else is ever passed on. */
var Context.picked: Set<String>
    get() = getSharedPreferences("apps", 0).getStringSet("picked", emptySet())!!
    set(value) = getSharedPreferences("apps", 0).edit().putStringSet("picked", value).apply()

fun Context.nameOf(app: String): String =
    runCatching { packageManager.getApplicationInfo(app, 0).loadLabel(packageManager).toString() }.getOrDefault(app)

fun Context.launchable(): List<Pair<String, String>> =
    packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
        .map { it.activityInfo.packageName }.distinct().filter { it != packageName }.map { it to nameOf(it) }

fun Context.maySeeUse(): Boolean = getSystemService(AppOpsManager::class.java)
    .unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), packageName) == AppOpsManager.MODE_ALLOWED

/** Which picked app is in front. Any other app is only "something else", and its name goes no further. */
class Front(private val context: Context) {
    private val usage = context.getSystemService(UsageStatsManager::class.java)
    private val power = context.getSystemService(PowerManager::class.java)
    private val keyguard = context.getSystemService(KeyguardManager::class.java)
    private var seen = 0L
    /** The app on top, even while the phone is locked. Android does not say when it shows again after unlocking. */
    private var app: String? = null

    fun now(): String? {
        val until = System.currentTimeMillis()
        val picked = context.picked
        val events = usage.queryEvents(if (seen == 0L) until - 3_600_000 else seen - 3_000, until)
        val event = UsageEvents.Event()
        var latest = seen
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (event.timeStamp <= seen) continue
            latest = maxOf(latest, event.timeStamp)
            if (event.eventType == UsageEvents.Event.ACTIVITY_RESUMED) app = event.packageName.takeIf { it in picked }
        }
        seen = latest
        // Asked directly: the lock screen's own events do not always come in pairs.
        return app?.takeIf { it in picked && power.isInteractive && !keyguard.isKeyguardLocked }
    }
}
