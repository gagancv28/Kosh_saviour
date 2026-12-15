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
class BankPackage:ReactPackage {
 override fun createNativeModules(ctx:ReactApplicationContext):List<NativeModule> = listOf(BankAlerts(ctx))
 override fun createViewManagers(ctx:ReactApplicationContext):List<ViewManager<*,*>> = emptyList()
}
