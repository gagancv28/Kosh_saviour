package kosh.tracker

import android.app.Notification

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import org.json.JSONObject

private val upi = setOf("com.google.android.apps.nbu.paisa.user", "com.phonepe.app",
  "net.one97.paytm", "in.org.npci.upiapp", "com.dreamplug.androidapp", "in.amazon.mShop.android.shopping")
private val trusted = upi + setOf("com.google.android.apps.messaging", "com.android.mms",
  "com.samsung.android.messaging", "com.oneplus.mms", "com.microsoft.android.smsorganizer",
  "com.android.messaging", "com.coloros.mcs", "com.vivo.mms", "com.miui.sms")
private val bank = Regex("(?i)(hdfc|icici|axisbank|axis.mobile|sbi|kotak|idfc|yesbank|pnb|canara|bobworld|bankofbaroda|indusind|federalbank|banking|bankmobile)")
private val sensitive = Regex("""(?i)\b(otp|one[ -]?time[ -]?(password|code|pin)|verification code|cvv|do not share|never share|login code|failed|declined|pending|reversed|requested|will be|unsuccessful|offer|win up to|discount|pre.approved|credit limit)\b""")
private val event = Regex("""(?i)\b(credited|received|deposited|debited|spent|withdrawn|paid|sent|transferred to)\b""")
private val amount = Regex("""(?i)(₹|\brs\.?|\binr)\s*\d""")

private object Queue {
  @Volatile var notifyJs: (() -> Unit)? = null
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("koshTracker", Context.MODE_PRIVATE)

  @Synchronized fun configure(ctx: Context, sms: Boolean, notif: Boolean, reset: Boolean) {
    val p = prefs(ctx)
    val edit = p.edit()
    if (reset) {
      edit.clear()
      ctx.getSharedPreferences("koshAlerts", Context.MODE_PRIVATE).edit().clear().apply()
    }
    edit.putBoolean("AUTO_SMS",sms).putBoolean("AUTO_NOTIF",notif).apply()
  }

  @Synchronized fun capture(ctx: Context, source: String, text: String, at: Long, sender: String) {
    val p = prefs(ctx)
    if (!p.getBoolean(source,false)) return
    val clean = text.replace(Regex("""\s+""")," ").trim()
    if (sensitive.containsMatchIn(clean) || !event.containsMatchIn(clean) || !amount.containsMatchIn(clean)) return
    val id = "alert:" + UUID.randomUUID()
    val entry = JSONObject().put("id",id).put("source",source).put("text",clean.take(1400))
      .put("at",at).put("sender",sender.take(100))
    p.edit().putString(id,entry.toString()).apply()
    runCatching { notifyJs?.invoke() }
  }

  // Read without deleting. JS acknowledges IDs only after SQLite commits.
  @Synchronized fun pending(ctx: Context) = prefs(ctx).all.filterKeys { it.startsWith("alert:") }
    .values.filterIsInstance<String>()
  @Synchronized fun ack(ctx: Context, ids: List<String>) {
    val edit = prefs(ctx).edit()
    ids.filter { it.startsWith("alert:") }.forEach { edit.remove(it) }
    edit.apply()
  }
}

class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context,intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)
    if (parts.isEmpty()) return
    Queue.capture(ctx,"AUTO_SMS",parts.joinToString("") { it.messageBody.orEmpty() },
      System.currentTimeMillis(),parts.first().originatingAddress.orEmpty())
  }
}

class BankListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    if (sbn.packageName !in trusted && !bank.containsMatchIn(sbn.packageName) &&
        sbn.packageName != Telephony.Sms.getDefaultSmsPackage(this)) return
    val n = sbn.notification
    if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    val title = n.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val body = n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: n.extras.getCharSequence(Notification.EXTRA_TEXT)
    Queue.capture(this,"AUTO_NOTIF","$title " + body?.toString().orEmpty(),sbn.postTime,sbn.packageName)
  }
}

class KoshTrackerModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private fun launch(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
  override fun definition() = ModuleDefinition {
    Name("KoshTracker")
    Events("onPending")
    OnStartObserving { Queue.notifyJs = { sendEvent("onPending") } }
    OnStopObserving { Queue.notifyJs = null }
    OnDestroy { Queue.notifyJs = null }
    Function("configure") { sms: Boolean, notif: Boolean, reset: Boolean ->
      Queue.configure(context,sms,notif,reset)
    }
    AsyncFunction("hasNotificationAccess") {
      val listener = ComponentName(context,BankListener::class.java)
      Settings.Secure.getString(context.contentResolver,"enabled_notification_listeners")
        .orEmpty().split(':').any { ComponentName.unflattenFromString(it) == listener }
    }
    AsyncFunction("openNotificationAccessSettings") { launch(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
    AsyncFunction("openAppInfoSettings") {
      launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName)))
    }
    AsyncFunction("openBatteryOptimizationSettings") { launch(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
    AsyncFunction("drainPendingEvents") { Queue.pending(context) }
    AsyncFunction("ack") { ids: List<String> -> Queue.ack(context,ids) }
    AsyncFunction("getInstalledUpiApps") {
      upi.filter { pkg -> runCatching { context.packageManager.getApplicationInfo(pkg,0).enabled }.getOrDefault(false) }
    }
    AsyncFunction("openHome") { pkg: String ->
      require(pkg in upi)
      launch(requireNotNull(context.packageManager.getLaunchIntentForPackage(pkg)))
    }
    AsyncFunction("open") { uri: String, pkg: String ->
      require(uri.startsWith("upi://pay?") && pkg in upi)
      launch(Intent(Intent.ACTION_VIEW,Uri.parse(uri)).setPackage(pkg))
    }
  }
}
