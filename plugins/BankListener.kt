package kosh.alerts
import android.app.Notification
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject

private fun Context.store() = getSharedPreferences("koshAlerts", Context.MODE_PRIVATE)
class BankListener : NotificationListenerService() {
 override fun onNotificationPosted(sbn: StatusBarNotification) {
  val prefs = store()
  if (sbn.packageName != prefs.getString("app","") || sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
  val extras = sbn.notification.extras
  val body = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: return
  val suffix = prefs.getString("suffix","").orEmpty()
  if (suffix.length != 4 || !body.contains(suffix) || !Regex("(?i)\\b(credited|received|deposited)\\b").containsMatchIn(body) || body.contains("OTP",true)) return
  val key = "tx:" + sbn.key.hashCode() + ":" + sbn.notification.`when` + ":" + body.hashCode()
  val entry = JSONObject().put("text",body.take(1200)).put("at",sbn.postTime)
  prefs.edit().putString(key,entry.toString()).apply()
 }
}
class BankAlerts(val ctx:ReactApplicationContext):ReactContextBaseJavaModule(ctx) {
 override fun getName() = "BankAlerts"
 @ReactMethod fun configure(pkg:String, suffix:String) {
  val p=ctx.store()
  val e=p.edit()
  if(pkg!=p.getString("app","") || suffix!=p.getString("suffix","")) e.clear()
  e.putString("app",pkg).putString("suffix",suffix).apply()
 }
 @ReactMethod fun pending(promise:Promise) {
  promise.resolve(JSONObject(ctx.store().all.filterKeys { it.startsWith("tx:") }).toString())
 }
 @ReactMethod fun ack(key:String) { if(key.startsWith("tx:")) ctx.store().edit().remove(key).apply() }
}
class UpiLauncher(private val ctx: ReactApplicationContext): ReactContextBaseJavaModule(ctx) {
 override fun getName() = "UpiLauncher"
 @ReactMethod fun openHome(pkg: String, promise: Promise) {
  try {
   require(pkg in setOf("com.google.android.apps.nbu.paisa.user", "com.phonepe.app", "net.one97.paytm",
    "in.org.npci.upiapp", "com.dreamplug.androidapp", "in.amazon.mShop.android.shopping"))
   val launch = ctx.packageManager.getLaunchIntentForPackage(pkg)
    ?: throw android.content.ActivityNotFoundException()
   ctx.startActivity(launch.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
   promise.resolve(null)
  } catch (e: Exception) {
   promise.reject("UPI_UNAVAILABLE","Open the selected app manually.",e)
  }
 }
 @ReactMethod fun open(uri: String, pkg: String, promise: Promise) {
  try {
   require(uri.startsWith("upi://pay?") && pkg in setOf("in.org.npci.upiapp","com.dreamplug.androidapp","in.amazon.mShop.android.shopping"))
   val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(uri))
    .setPackage(pkg).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
   ctx.startActivity(intent)
   promise.resolve(null)
  } catch (e: Exception) {
   promise.reject("UPI_UNAVAILABLE","Unable to open this UPI app.",e)
  }
 }
}
class BankPackage:ReactPackage {
 override fun createNativeModules(ctx:ReactApplicationContext):List<NativeModule> = listOf(BankAlerts(ctx),UpiLauncher(ctx))
 override fun createViewManagers(ctx:ReactApplicationContext):List<ViewManager<*,*>> = emptyList()
}
