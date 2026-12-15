const {
  withAndroidManifest,
  withMainApplication,
} = require("expo/config-plugins");
const fs = require("fs"),
  path = require("path");
module.exports = (config) => {
  withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0];
    app.$["android:allowBackup"] = "false";
    app.service = (app.service || []).filter(
      (x) => x.$["android:name"] !== "kosh.alerts.BankListener",
    );
    app.service.push({
      $: {
        "android:name": "kosh.alerts.BankListener",
        "android:permission":
          "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
        "android:exported": "false",
        "android:label": "Kosh bank credits",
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
    return c;
  });
  return withMainApplication(config, (c) => {
    let src = c.modResults.contents;
    if (!src.includes("kosh.alerts.BankPackage()"))
      src = src.replace(
        /PackageList\(this\).packages.apply\s*\{/,
        "$&\n              add(kosh.alerts.BankPackage())",
      );
    if (!src.includes("kosh.alerts.BankPackage()"))
      throw Error("Missing React package list");
    c.modResults.contents = src;
    const dir = path.join(
      c.modRequest.platformProjectRoot,
      "app/src/main/java/kosh/alerts",
    );
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, "BankListener.kt"),
      path.join(dir, "BankListener.kt"),
    );
    return c;
  });
};
