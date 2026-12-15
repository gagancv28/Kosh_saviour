import NetInfo from "@react-native-community/netinfo";
import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { Config, rupees } from "../types";
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});
export function subscribe(change: (online: boolean) => void) {
  let previous: boolean | undefined;
  const receive = (
    s: import("@react-native-community/netinfo").NetInfoState,
  ) => {
    const online = s.isConnected === true && s.isInternetReachable === true;
    if (previous !== online) {
      previous = online;
      change(online);
    }
  };
  const off = NetInfo.addEventListener(receive);
  const sub = AppState.addEventListener("change", (s) => {
    if (s === "active")
      void NetInfo.refresh()
        .then(receive)
        .catch(() => {
          previous = false;
          change(false);
        });
  });
  return () => {
    off();
    sub.remove();
  };
}
async function permission() {
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("default", {
      name: "Kosh",
      importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  const p = await Notifications.getPermissionsAsync();
  return (
    p.granted ||
    (p.canAskAgain && (await Notifications.requestPermissionsAsync()).granted)
  );
}
export async function notifyCredit(n: number) {
  if (await permission())
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Kosh · Offline Mode",
        body: rupees(n) + " calculated & queued locally",
      },
      trigger: null,
    });
}
export async function scheduleDrip(c: Config) {
  await Notifications.cancelScheduledNotificationAsync("drip");
  if (!c.drip_amount || !(await permission())) return;
  const time = { hour: 8, minute: 0 };
  const T = Notifications.SchedulableTriggerInputTypes;
  await Notifications.scheduleNotificationAsync({
    identifier: "drip",
    content: {
      title: "Kosh · Drip review",
      body: "Open Kosh to review your allowance.",
    },
    trigger:
      c.drip_mode === "DAILY"
        ? { type: T.DAILY, ...time }
        : { type: T.WEEKLY, weekday: 2, ...time },
  });
}
