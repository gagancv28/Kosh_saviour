import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Modal,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
  Pressable,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LockKeyhole } from "lucide-react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { validUpi, amountOf, validAmount } from "../types";
import type { Treasury } from "../useTreasury";
import {
  Button,
  T,
  Label,
  Field,
  Hint,
  Choices,
  green,
  ink,
  s,
  paper,
  amber,
} from "./ui";

export function Brand() {
  return (
    <View style={s.row}>
      <View style={{ flexDirection: "row", gap: 2, alignItems: "flex-end" }}>
        {[14, 20, 26].map((h) => (
          <View
            key={h}
            style={{ width: 6, height: h, backgroundColor: green }}
          />
        ))}
      </View>
      <T size={26} bold>
        Kosh
      </T>
    </View>
  );
}

export function LockScreen({ unlock }: { unlock: () => Promise<void> }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [unavailable, setUnavailable] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    if (Platform.OS === "web")
      void LocalAuthentication.hasHardwareAsync()
        .then((has) => setUnavailable(!has))
        .catch(() =>
          setError(
            "Could not check browser authentication. Try unlocking again.",
          ),
        );
  }, []);
  async function enter(bypass = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!(Platform.OS === "web" && unavailable && bypass)) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: "Unlock Kosh",
          disableDeviceFallback: false,
          fallbackLabel: "Use device PIN",
          cancelLabel: "Cancel",
        });
        if (!result.success) {
          setError(
            "Kosh is still locked. Try again with your device credentials.",
          );
          return;
        }
      }
      await unlock();
    } catch {
      setError(
        "Could not unlock Kosh. Check your device settings and try again.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: 24,
        backgroundColor: paper,
      }}
    >
      <View
        style={{ alignSelf: "center", width: "100%", maxWidth: 375, gap: 24 }}
      >
        <View style={{ alignItems: "center" }}>
          <Brand />
        </View>
        <View
          style={[
            s.card,
            { borderColor: ink, padding: 22, gap: 18, alignItems: "center" },
          ]}
        >
          <LockKeyhole color={green} size={34} strokeWidth={1.7} />
          <T size={16} style={{ textAlign: "center" }}>
            <T bold color={green} size={16}>
              Vault Protected
            </T>{" "}
            · Unlock with Fingerprint or Device PIN
          </T>
          {error && (
            <T accessibilityRole="alert" color={amber} size={13}>
              {error}
            </T>
          )}
          <View style={{ width: "100%", gap: 12 }}>
            <Button
              primary
              title="Unlock Kosh"
              busy={busy}
              onPress={() => enter()}
            />
            {Platform.OS === "web" &&
              (unavailable ? (
                <>
                  <Hint>
                    This browser has no available device authenticator. Preview
                    access only.
                  </Hint>
                  <Button
                    title="Bypass in Web Preview"
                    disabled={busy}
                    onPress={() => enter(true)}
                  />
                </>
              ) : (
                <Hint>
                  Your browser may ask to create a local Kosh passkey.
                </Hint>
              ))}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

export function Setup({ m }: { m: Treasury }) {
  const [c, set] = useState(m.data.config),
    [openingA, A] = useState(""),
    [openingB, B] = useState(""),
    [allowance, setAmount] = useState(""),
    [baseline, setBaseline] = useState(""),
    [error, fail] = useState(""),
    [saving, wait] = useState(false);
  const busy = saving || m.busy;
  async function save() {
    if (busy) return;
    const first = c.bankA_upi_id.trim(),
      second = c.bankB_upi_id.trim();
    if (!c.bankA_label.trim() || !c.bankB_label.trim())
      return fail("Enter both bank names.");
    if (
      !validUpi(first) ||
      !validUpi(second) ||
      first.toLowerCase() === second.toLowerCase()
    )
      return fail("Enter two different UPI IDs in the format name@bank.");
    if (
      [openingA, openingB, allowance, baseline].some(
        (x) =>
          x.trim() &&
          !/^0(?:\.0{1,2})?$/.test(x.trim()) &&
          !validAmount(amountOf(x)),
      )
    )
      return fail(
        "Use zero or a positive amount with up to two decimal places.",
      );
    wait(true);
    fail("");
    try {
      await m.save(
        {
          ...c,
          bankA_label: c.bankA_label.trim(),
          bankB_label: c.bankB_label.trim(),
          bankA_upi_id: first,
          bankB_upi_id: second,
          drip_amount: amountOf(allowance),
          monthly_essentials: amountOf(baseline),
        },
        amountOf(openingA),
        amountOf(openingB),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal visible onRequestClose={() => {}} animationType="fade">
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 18 }}
          >
            <View
              style={{
                width: "100%",
                maxWidth: 500,
                alignSelf: "center",
                gap: 16,
              }}
            >
              <View style={s.between}>
                <Brand />
                <Label color={green}>Account setup</Label>
              </View>
              <View style={[s.card, { borderColor: ink }]}>
                <T bold size={24}>
                  Your two accounts
                </T>
                <Hint>
                  Enter the balances you have today. Blank amounts start at
                  zero. Kosh keeps this ledger on your device.
                </Hint>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={m.switchMode}
                  style={{ minHeight: 42, justifyContent: "center" }}
                >
                  <T bold size={13} color={green}>
                    Load Sample Demo Data
                  </T>
                </Pressable>
                {(["A", "B"] as const).map((k) => {
                  const name = k === "A" ? "bankA_label" : "bankB_label",
                    upi = k === "A" ? "bankA_upi_id" : "bankB_upi_id";
                  return (
                    <View key={k} style={{ gap: 10 }}>
                      <View style={s.rule} />
                      <Label color={k === "A" ? ink : green}>
                        {k === "A"
                          ? "Primary spend account · Bank A"
                          : "Vault savings account · Bank B"}
                      </Label>
                      <Field
                        label={"Bank " + k + " name"}
                        value={c[name]}
                        onChangeText={(x) => set({ ...c, [name]: x })}
                      />
                      <Field
                        label={"Bank " + k + " UPI ID"}
                        value={c[upi]}
                        onChangeText={(x) => set({ ...c, [upi]: x })}
                      />
                      <Field
                        label={
                          k === "A"
                            ? "Available balance (₹)"
                            : "Vault balance (₹)"
                        }
                        keyboardType="decimal-pad"
                        placeholder="0"
                        value={k === "A" ? openingA : openingB}
                        onChangeText={k === "A" ? A : B}
                      />
                    </View>
                  );
                })}
                <View style={s.rule} />
                <Label>Drip allowance</Label>
                <Choices
                  options={["Daily", "Weekly"]}
                  value={c.drip_mode === "DAILY" ? "Daily" : "Weekly"}
                  select={(x) =>
                    set({ ...c, drip_mode: x === "Daily" ? "DAILY" : "WEEKLY" })
                  }
                />
                <Field
                  label="Allowance (₹) · 0 to pause"
                  value={allowance}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                />
                <Field
                  label="Baseline monthly essentials (₹) · Optional"
                  value={baseline}
                  onChangeText={setBaseline}
                  keyboardType="decimal-pad"
                />
                <Hint>
                  Include rent, groceries and bills. Kosh uses this estimate as
                  a minimum reserve when calculating splits.
                </Hint>
                {!!(error || m.error) && (
                  <T accessibilityRole="alert" color={amber}>
                    {error || m.error}
                  </T>
                )}
                <Button
                  primary
                  title="Open my treasury"
                  disabled={busy}
                  busy={saving}
                  onPress={save}
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
