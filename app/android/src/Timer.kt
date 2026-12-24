package dev.lingualedger.client

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

private const val LOOK_MS = 1_500L
private const val QUIET = 1
private const val OFFER = 2
private const val CLOCK = 3

/** Android refuses this from the background now and then. The next time the app opens tries again. */
fun Context.keepTime() { runCatching { startForegroundService(Intent(this, Timer::class.java)) } }

/** After a restart or an update, go back to noticing the picked apps. */
class Restart : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { if (context.picked.isNotEmpty()) context.keepTime() }
}

/**
 * Keeps the site's small timer page open out of sight. The page holds every rule and all the practice.
 * This only shows what it says, tells it which picked app is in front, and passes on what was pressed.
 */
class Timer : Service() {
    companion object { @Volatile var current: Timer? = null; private set }

    private val looking = HandlerThread("looking").apply { start() }
    private val looker by lazy { Handler(looking.looper) }
    private val notes by lazy { getSystemService(NotificationManager::class.java) }
    private lateinit var web: WebView
    private var clock: JSONObject? = null
    /** When the clock would have started, had it never been paused. By this phone's own time, which may differ from the server's. */
    private var since = 0L
    private var shown = 0
    /** The page is up and signed in. */
    @Volatile var ready = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        current = this
        notes.createNotificationChannel(NotificationChannel("quiet", "Ready to notice your apps", NotificationManager.IMPORTANCE_MIN))
        notes.createNotificationChannel(NotificationChannel("clock", "Practice timer", NotificationManager.IMPORTANCE_DEFAULT).apply { setSound(null, null) })
        notes.createNotificationChannel(NotificationChannel("offer", "Start practice?", NotificationManager.IMPORTANCE_HIGH))
        web = page(this, onLost = ::openSoon)
        web.loadUrl("$site/mini")
        val front = Front(this)
        looker.post(object : Runnable {
            override fun run() {
                runCatching { if (picked.isNotEmpty() && maySeeUse()) report(front.now()) }
                looker.postDelayed(this, LOOK_MS)
            }
        })
    }

    /** The page may have opened before anyone signed in. */
    fun openIfLost() { if (!ready) main.post { web.loadUrl("$site/mini") } }
    /** Not at once: the page has no clock to show until it has loaded. */
    fun rest() { main.removeCallbacks(resting); main.postDelayed(resting, 15_000) }
    /** Android drops what was shown before notifications were allowed. */
    fun showAgain() { main.post { if (current === this) display() } }
    private fun openSoon() { main.postDelayed({ if (current === this) web.loadUrl("$site/mini") }, 30_000) }

    private fun report(app: String?) = web.tell("ledger-activity", JSONArray().apply {
        if (app != null) put(JSONObject().put("id", "app:$app").put("name", nameOf(app)).put("title", "").put("artist", "").put("playing", JSONObject.NULL))
    })

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        display()
        intent?.action?.let { press ->
            if (press == "start" || press == "later") withdraw()
            web.tell("ledger-press", press)
        }
        return START_STICKY
    }

    fun offer(name: String) {
        notes.notify(OFFER, Notification.Builder(this, "offer").setSmallIcon(R.drawable.book).setColor(getColor(R.color.clay))
            .setContentTitle("Start practice?").setContentText(name).setAutoCancel(true).setContentIntent(openApp())
            .addAction(button("Start", "start")).addAction(button("Not now", "later")).setTimeoutAfter(60_000).build())
    }

    fun withdraw() = notes.cancel(OFFER)

    fun show(next: JSONObject?) = main.post {
        clock = next
        since = System.currentTimeMillis() - (next?.optLong("seconds") ?: 0) * 1000
        if (next != null) withdraw()
        display()
        if (next == null) rest()
    }.let { }

    private val resting = Runnable { if (current === this && clock == null && picked.isEmpty()) stopSelf() }

    /** The clock has a notification of its own. Sharing one kept the quiet, folded look of the idle one. */
    private fun display() {
        val id = if (clock == null) QUIET else CLOCK
        val note = clock?.let(::timing) ?: waiting()
        if (id == shown) { notes.notify(id, note); return }
        if (Build.VERSION.SDK_INT >= 34) startForeground(id, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(id, note)
        if (shown != 0) notes.cancel(shown)
        shown = id
    }

    private fun waiting(): Notification = Notification.Builder(this, "quiet").setSmallIcon(R.drawable.book).setColor(getColor(R.color.clay))
        .setContentTitle("Ready when you are").setContentIntent(openApp()).setOngoing(true).build()

    private fun timing(clock: JSONObject): Notification {
        val seconds = clock.getLong("seconds")
        val note = Notification.Builder(this, "clock").setSmallIcon(R.drawable.book).setColor(getColor(R.color.clay))
            .setContentTitle(clock.getString("title")).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(openApp())
            .addExtras(Bundle().apply { putBoolean("android.requestPromotedOngoing", true) })
        if (clock.getBoolean("running")) {
            note.setContentText(clock.getString("detail")).setShowWhen(true).setUsesChronometer(true)
                .setWhen(since).addAction(button("Pause", "pause"))
        } else {
            val time = if (seconds >= 3600) "%d:%02d:%02d".format(seconds / 3600, seconds / 60 % 60, seconds % 60) else "%d:%02d".format(seconds / 60, seconds % 60)
            note.setContentText("Paused at $time").setShowWhen(false).addAction(button("Resume", "resume")).addAction(button("Done", "done"))
            if (Build.VERSION.SDK_INT >= 36) note.setShortCriticalText(time)
        }
        if (Build.VERSION.SDK_INT >= 31) note.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return note.build()
    }

    private fun openApp(): PendingIntent = PendingIntent.getActivity(this, 0, Intent(this, Main::class.java), PendingIntent.FLAG_IMMUTABLE)
    private fun button(label: String, press: String): Notification.Action = Notification.Action.Builder(
        null, label, PendingIntent.getForegroundService(this, press.hashCode(), Intent(this, Timer::class.java).setAction(press), PendingIntent.FLAG_IMMUTABLE),
    ).build()

    override fun onDestroy() {
        current = null
        looking.quitSafely()
        withdraw()
        web.destroy()
        super.onDestroy()
    }
}
