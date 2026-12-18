import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform, PermissionsAndroid } from "react-native";
import type { RawAlertEvent } from "../../src/services/autoLedgerIngestor";
type Tracker = {
  addListener(name: "onPending", listener: () => void): { remove(): void };
  configure(sms: boolean, notif: boolean, reset: boolean): void;
  hasNotificationAccess(): Promise<boolean>;
  openNotificationAccessSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  openAppInfoSettings(): Promise<void>;
  drainPendingEvents(): Promise<string[]>;
  ack(ids: string[]): Promise<void>;
  getInstalledUpiApps(): Promise<string[]>;
  openHome(pkg: string): Promise<void>;
  open(uri: string, pkg: string): Promise<void>;
};
export const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<Tracker>("KoshTracker")
    : null;
export const isAvailable = () => !!native;
export const hasNotificationAccess = async () =>
  native?.hasNotificationAccess() ?? false;
export const openNotificationAccessSettings = async () =>
  native?.openNotificationAccessSettings();
export const openAppInfoSettings = async () => native?.openAppInfoSettings();
export const openBatteryOptimizationSettings = async () =>
  native?.openBatteryOptimizationSettings();
export const getInstalledUpiApps = async () =>
  native?.getInstalledUpiApps() ?? [];
export async function drainPendingEvents(): Promise<RawAlertEvent[]> {
  return ((await native?.drainPendingEvents()) ?? []).map((s) => JSON.parse(s));
}
const sms = () => [
  PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
  PermissionsAndroid.PERMISSIONS.READ_SMS,
];
export async function hasSmsPermission() {
  return (
    !!native &&
    (await Promise.all(sms().map((p) => PermissionsAndroid.check(p)))).every(
      Boolean,
    )
  );
}
export async function requestSmsPermission() {
  if (!native) return false;
  const result = await PermissionsAndroid.requestMultiple(sms());
  return sms().every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}
