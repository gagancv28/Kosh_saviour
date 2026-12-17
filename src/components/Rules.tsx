import React, { useEffect, useState } from "react";
import {
  View,
  NativeModules,
  Linking,
  Alert,
  Platform,
  Pressable,
} from "react-native";
import { Treasury } from "../useTreasury";
import { DataManagement } from "./DataManagement";
import {
  amountOf,
  nextRelease,
  optionalAmount,
  rupees,
  Config,
} from "../types";
import {
  T,
  s,
  Button,
  Choices,
  AccountModePicker,
  Field,
  Hint,
  Label,
  green,
  ink,
  amber,
} from "./ui";
export function Rules({ m }: { m: Treasury }) {
  const [c, set] = useState(m.data.config),
    [amount, setAmount] = useState(String(c.drip_amount)),
    [now, tick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const [baseline, changeBaseline] = useState(String(c.monthly_essentials)),
    [saved, mark] = useState(false),
    [saving, wait] = useState(false);
  const drip = m.data.queue.find((q) => q.kind === "DRIP");
  const single = c.account_mode === "SINGLE_ACCOUNT";
  const virtual = m.data.config.account_mode === "SINGLE_ACCOUNT";
  const switching = c.account_mode !== m.data.config.account_mode;
  const insufficient =
    m.data.balance.B < (drip?.final_lock ?? m.data.config.drip_amount);
  const blocked = m.data.queue.some((q) => q.launched);
  useEffect(() => {
    mark(false);
  }, [c, baseline, amount]);
  const next = nextRelease(c.drip_mode, now),
    sec = Math.floor((next - now) / 1000);
  const field = (label: string, k: keyof Config) => (
    <Field
      label={label}
      value={String(c[k])}
      onChangeText={(x) => set({ ...c, [k]: x })}
    />
  );

  return (
    <>
      <T size={32} bold>
        Drip & rules
      </T>
      <View style={[s.card, m.appLock && { borderColor: ink }]}>
        <Label>Security</Label>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="App Lock"
          accessibilityState={{ checked: m.appLock, disabled: m.savingLock }}
          disabled={m.savingLock}
          onPress={m.toggleLock}
          style={[s.between, { minHeight: 46 }]}
        >
          <T bold size={17}>
            App Lock
          </T>
          <View
            style={[
              s.row,
              {
                paddingHorizontal: 12,
                paddingVertical: 9,
                borderWidth: 1,
                borderColor: m.appLock ? green : ink,
              },
            ]}
          >
            <View
              style={{
                width: 9,
                height: 9,
                borderWidth: 1,
                borderColor: m.appLock ? green : ink,
                backgroundColor: m.appLock ? green : "white",
              }}
            />
            <Label color={m.appLock ? green : ink}>
              {m.appLock ? "On" : "Off"}
            </Label>
          </View>
        </Pressable>
        <Hint>
          {Platform.OS === "web"
            ? "Locks both ledgers on reload. Preview bypass is available only without a device authenticator."
            : "Unlock both ledgers with your fingerprint or device PIN when starting Kosh or after choosing Lock now. Switching apps keeps Kosh unlocked."}{" "}
          Changes save immediately.
        </Hint>
        {m.appLock && (
          <Button
            title="Lock now"
            disabled={m.savingLock}
            onPress={m.lockNow}
          />
        )}
      </View>
      <View style={s.card}>
        <Label>
          {m.data.config.bankB_label} → {m.data.config.bankA_label}
        </Label>
        <Choices
          options={["Daily Drip", "Weekly Drip"]}
          value={c.drip_mode === "DAILY" ? "Daily Drip" : "Weekly Drip"}
          select={(v) =>
            set({ ...c, drip_mode: v === "Daily Drip" ? "DAILY" : "WEEKLY" })
          }
        />
        <Field
          label="Allowance (₹) · 0 to pause"
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
        />
        {amountOf(amount) > 0 && (
          <>
            <T size={19} color={green} bold>
              Next in {Math.floor(sec / 86400)}d {Math.floor(sec / 3600) % 24}h{" "}
              {Math.floor(sec / 60) % 60}m {sec % 60}s
            </T>
            <Hint>
              {c.drip_mode === "DAILY" ? "Every morning" : "Every Monday"} at 8
              AM local time. Open Kosh to approve the release from{" "}
              {virtual ? "your Virtual Vault" : "Bank B"}. Missed releases do
              not stack.
            </Hint>
          </>
        )}
        {drip ? (
          <T bold color={green}>
            Due now · {rupees(drip.final_lock)}
          </T>
        ) : (
          <Hint>
            {m.data.config.drip_amount
              ? "Release unlocks at the scheduled time."
              : "Set and save an allowance to enable releases."}
          </Hint>
        )}
        {insufficient && <T color={amber}>Insufficient Vault balance</T>}
        {drip && !virtual && !m.online && (
          <Hint>Connect to release this allowance.</Hint>
        )}
        {drip && blocked && (
          <Hint>Review the pending payment on Home first.</Hint>
        )}
        <Button
          title="Release Scheduled Drip Now"
          disabled={
            m.busy ||
            switching ||
            !drip ||
            insufficient ||
            (!virtual && !m.online) ||
            blocked
          }
          onPress={() => {
            if (drip) void m.pay(drip.id, drip.final_lock);
          }}
        />
      </View>
      <View style={s.card}>
        <Label>Your own accounts</Label>
        <AccountModePicker
          mode={c.account_mode}
          onChange={(account_mode) => {
            if (account_mode === c.account_mode || saving) return;
            set({
              ...c,
              account_mode,
              ...(virtual && account_mode === "TWO_ACCOUNT"
                ? { bankB_label: "Bank B", bankB_upi_id: "" }
                : {}),
            });
          }}
        />
        {switching && (
          <Hint>
            Saving keeps both tracked balances unchanged. Kosh won’t move money
            at your bank. Check your actual balances before switching.
          </Hint>
        )}
        {field("Bank A · spending account", "bankA_label")}
        {field("Bank A UPI ID", "bankA_upi_id")}
        {!single && (
          <>
            {field("Bank B · savings account", "bankB_label")}
            {field("Bank B UPI ID", "bankB_upi_id")}
          </>
        )}
        <Field
          label="Baseline monthly essentials (₹)"
          keyboardType="decimal-pad"
          value={baseline}
          onChangeText={changeBaseline}
        />
        <Hint>
          {m.demo
            ? "Changes here only affect the sample accounts."
            : single
              ? "Protected funds remain in your bank account."
              : "Check both IDs in your UPI app. Balances are local estimates."}
        </Hint>
      </View>
      {single && (
        <View style={s.card}>
          <Hint>
            Want harder separation? Move your Protected balance into a sweep FD
            / savings pocket in your bank app, or switch to Two Accounts
            anytime.
          </Hint>
        </View>
      )}
      {!m.demo && NativeModules.BankAlerts && (
        <View style={s.card}>
          <Label>Optional Android credit alerts</Label>
          <Hint>
            Notification access can read all notifications. Kosh filters locally
            to one app and account. Use only a trusted bank app. Save settings,
            then grant access. Clear the package to stop.
          </Hint>
          {field("Bank app package (e.g. com.example.bank)", "alerts_package")}
          {field("Bank A last four digits", "account_suffix")}
          <Button
            title="Notification access settings"
            onPress={() =>
              Linking.sendIntent(
                "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS",
              ).catch(() => Alert.alert("Open notification access in Settings"))
            }
          />
        </View>
      )}

      <Button
        primary
        title="Save rules"
        busy={saving}
        disabled={m.busy}
        onPress={async () => {
          wait(true);
          try {
            const success = await m.save(
              {
                ...c,
                monthly_essentials: optionalAmount(baseline),
                drip_amount: optionalAmount(amount),
                bankA_label: c.bankA_label.trim(),
                bankB_label: c.bankB_label.trim(),
                bankA_upi_id: c.bankA_upi_id.trim(),
                bankB_upi_id: c.bankB_upi_id.trim(),
              },
              0,
              0,
            );
            mark(success);
          } finally {
            wait(false);
          }
        }}
      />
      {saved && (
        <T accessibilityRole="alert" color={green} bold>
          Rules saved on this device.
        </T>
      )}
      <DataManagement m={m} />
    </>
  );
}
