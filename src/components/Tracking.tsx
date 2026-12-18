import React, { useEffect, useState } from "react";
import { AppState, View, Platform } from "react-native";
import * as tracker from "../../modules/kosh-tracker";
import type { Treasury } from "../useTreasury";
import { Button, Hint, Label, T, s, amber, green } from "./ui";

export function Tracking({ m }: { m: Treasury }) {
  const c = m.data.config;
  const [sms, setSms] = useState(false),
    [access, setAccess] = useState(false),
    [message, show] = useState(""),
    [busy, setBusy] = useState(false);
  async function refresh() {
    setSms(await tracker.hasSmsPermission());
    setAccess(await tracker.hasNotificationAccess());
  }
  useEffect(() => {
    if (!tracker.isAvailable()) return;
    const check = () =>
      refresh().catch(() => show("Check permissions in Android Settings."));
    check();
    const sub = AppState.addEventListener("change", (v) => {
      if (v === "active") void check();
    });
    return () => sub.remove();
  }, []);
  async function act(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    show("");
    try {
      await fn();
      await refresh();
    } catch {
      show(
        "Unable to open this setting. Check Kosh permissions in Android Settings.",
      );
    } finally {
      setBusy(false);
    }
  }
  const smsActive = !!c.auto_sms_enabled && sms,
    notifActive = !!c.auto_notif_enabled && access;
  return (
    <View style={s.card}>
      <Label>Auto-tracking (Android)</Label>
      {!tracker.isAvailable() ? (
        <Hint>
          Background SMS &amp; notification tracking runs in the Kosh Android
          APK. {Platform.OS === "web" ? "On web, use" : "Use"} Import SMS /
          Statement in the Ledger tab or [ Adjust ] on Home.
        </Hint>
      ) : m.demo ? (
        <Hint>
          Switch to your personal ledger to enable bank tracking. Sample data
          stays separate.
        </Hint>
      ) : (
        <>
          <Hint>
            Stays strictly on this device. OTPs are ignored. Save your account
            endings above before enabling sync. Android SMS access permits
            reading messages. Kosh listens only for new alerts.
          </Hint>
          <T bold>Bank SMS Auto-Sync</T>
          <Label color={smsActive ? green : amber}>
            {smsActive ? "ACTIVE" : "NOT ENABLED"}
          </Label>
          <Button
            disabled={busy}
            active={smsActive}
            title={c.auto_sms_enabled ? "Turn off SMS sync" : "Enable SMS sync"}
            onPress={() =>
              act(async () => {
                if (c.auto_sms_enabled) return m.setTracking("sms", false);
                if (await tracker.requestSmsPermission())
                  return m.setTracking("sms", true);
                show(
                  "SMS permission was not granted. You can still import alerts in Ledger.",
                );
              })
            }
          />
          {c.auto_sms_enabled === 1 && !sms && (
            <Button
              title="Request SMS permission"
              onPress={() => act(tracker.requestSmsPermission)}
            />
          )}
          <View style={s.rule} />
          <T bold>UPI &amp; Bank Notification Sync</T>
          <Label color={notifActive ? green : amber}>
            {notifActive ? "ACTIVE" : "NOT ENABLED"}
          </Label>
          <Hint>
            Notification access lets Android share notifications with Kosh. Kosh
            filters for payment, banking and SMS alerts locally.
          </Hint>
          <Button
            disabled={busy}
            active={notifActive}
            title={
              c.auto_notif_enabled
                ? "Turn off notification sync"
                : "Enable notification sync"
            }
            onPress={() =>
              act(async () => {
                const enable = !c.auto_notif_enabled;
                if ((await m.setTracking("notif", enable)) && enable && !access)
                  await tracker.openNotificationAccessSettings();
              })
            }
          />
          <Button
            title="Notification Access Settings"
            onPress={() => act(tracker.openNotificationAccessSettings)}
          />
          {(!smsActive || !notifActive) && (
            <View style={[s.card, { gap: 8 }]}>
              <Label>Android setup</Label>
              <Hint>
                Android 13–16 sideloaded APK? If you trust this build, tap Open
                App Info → ⋮ → Allow restricted settings, then enable
                Notification/SMS access. Options vary by phone.
              </Hint>
              <Button
                title="Open App Info"
                onPress={() => act(tracker.openAppInfoSettings)}
              />
              <Hint>
                For background tracking, open Battery Settings and set Kosh to
                Unrestricted if available.
              </Hint>
              <Button
                title="Battery Settings"
                onPress={() => act(tracker.openBatteryOptimizationSettings)}
              />
            </View>
          )}
          <Hint>
            {c.last_auto_event_at
              ? "Last captured: " +
                new Date(c.last_auto_event_at).toLocaleString("en-IN") +
                " · " +
                c.last_auto_label
              : "No alerts captured yet"}
          </Hint>
          <Button
            disabled={busy}
            title="Sync Pending Queue Now"
            onPress={() =>
              act(async () => {
                const count = await m.syncAlerts();
                show(count + " new transactions recorded.");
              })
            }
          />
          {!!message && <T accessibilityLiveRegion="polite">{message}</T>}
        </>
      )}
    </View>
  );
}
