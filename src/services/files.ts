import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as Notifications from "expo-notifications";

export async function downloadLedger(json: string) {
  if (!(await Sharing.isAvailableAsync()))
    throw Error("File sharing is unavailable on this device.");
  const file = new File(Paths.cache, "Kosh-" + Date.now() + ".json");
  try {
    file.create();
    file.write(json);
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      UTI: "public.json",
      dialogTitle: "Export My Ledger",
    });
  } finally {
    if (file.exists) file.delete();
  }
}
export async function clearLocalExtras() {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.dismissAllNotificationsAsync();
}
