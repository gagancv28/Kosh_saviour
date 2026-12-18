const {
  withAndroidManifest,
  withMainApplication,
} = require("expo/config-plugins");
module.exports = (config) => {
  withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    const queries = (manifest.queries ??= [{}]);
    const packages = ((queries[0] ??= {}).package ??= []);
    for (const name of [
      "com.google.android.apps.nbu.paisa.user",
      "com.phonepe.app",
      "net.one97.paytm",
      "in.org.npci.upiapp",
      "com.dreamplug.androidapp",
      "in.amazon.mShop.android.shopping",
    ]) {
      if (!packages.some((p) => p.$["android:name"] === name))
        packages.push({ $: { "android:name": name } });
    }
    const intents = (queries[0].intent ??= []);
    if (
      !intents.some((i) => i.data?.some((d) => d.$["android:scheme"] === "upi"))
    )
      intents.push({
        action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
        data: [{ $: { "android:scheme": "upi" } }],
      });
    const app = c.modResults.manifest.application[0];
    app.$["android:allowBackup"] = "false";
    app.service = (app.service || []).filter(
      (x) =>
        x.$["android:name"] !== "kosh.alerts.BankListener" &&
        x.$["android:name"] !== "kosh.tracker.BankListener",
    );
    app.service.push({
      $: {
        "android:name": "kosh.tracker.BankListener",
        "android:permission":
          "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
        "android:exported": "false",
        "android:label": "Kosh bank alerts",
      },
      "intent-filter": [
        {
          action: [
            {
              $: {
                "android:name":
                  "android.service.notification.NotificationListenerService",
              },
            },
          ],
        },
      ],
    });
    app.receiver = (app.receiver || []).filter(
      (r) => r.$["android:name"] !== "kosh.tracker.SmsReceiver",
    );
    app.receiver.push({
      $: {
        "android:name": "kosh.tracker.SmsReceiver",
        "android:exported": "true",
        "android:permission": "android.permission.BROADCAST_SMS",
      },
      "intent-filter": [
        {
          action: [
            {
              $: { "android:name": "android.provider.Telephony.SMS_RECEIVED" },
            },
          ],
        },
      ],
    });
    return c;
  });
  return withMainApplication(config, (c) => {
    c.modResults.contents = c.modResults.contents.replace(
      "add(kosh.alerts.BankPackage())",
      "",
    );
    return c;
  });
};
