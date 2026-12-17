import React, { useEffect, useRef, useState } from "react";
import { View, Platform, Pressable, Modal } from "react-native";
import {
  T,
  Label,
  Button,
  Field,
  Hint,
  green,
  amber,
  line,
  s,
  paper,
  ink,
} from "./ui";
import { Treasury } from "../useTreasury";
import { validAmount, amountOf, validUpi, rupees } from "../types";
import { MerchantScanner } from "./MerchantScanner";
import { categories, classify } from "../services/merchantQr";
import { secondsLeft, cooldownMs } from "../services/paymentRules";
export function EmergencyVaultScanner({ m }: { m: Treasury }) {
  const [scanner, showScanner] = useState(false),
    [name, setName] = useState(""),
    [detected, setDetected] = useState(-1);
  const [prompt, setPrompt] = useState(false),
    [message, notify] = useState(""),
    [rawQr, setRawQr] = useState<string>();
  const [payee, p] = useState(""),
    [value, v] = useState(""),
    [index, choose] = useState(-1),
    [deadline, start] = useState(0),
    [left, tick] = useState(90),
    [auth, setAuth] = useState(false);
  const pending = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    if (m.qrImage) showScanner(true);
  }, [m.qrImage]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(
      () => tick(secondsLeft(deadline, performance.now())),
      250,
    );
    return () => clearInterval(timer);
  }, [deadline]);
  function reset() {
    notify("");
    setPrompt(false);
    start(0);
    tick(90);
  }
  const n = amountOf(value),
    impulse = index >= 3,
    c = m.data.config;
  const valid =
    validAmount(n) &&
    validUpi(payee) &&
    n <= m.data.balance.B &&
    index >= 0 &&
    !!c.onboarding_complete;
  async function submit(confirmed = false) {
    if (!valid || pending.current) return;
    if (m.data.queue.some((q) => q.launched)) {
      notify("Verify your pending transfer on Home first.");
      return;
    }
    if (impulse && !deadline) {
      start(performance.now() + cooldownMs);
      return;
    }
    if (impulse && secondsLeft(deadline, performance.now()) > 0) return;
    pending.current = true;
    notify("");
    setAuth(true);
    try {
      if (!confirmed && !impulse) {
        const r = await m
          .authenticatePayment(rupees(n))
          .catch(() => ({ success: false }));
        if (!mounted.current) return;
        if (!r.success) {
          if (Platform.OS === "web") {
            setPrompt(true);
            return;
          }
          notify(
            "Authentication required. Unlock with device credentials or biometrics.",
          );
          return;
        }
      }
      if (!mounted.current) return;
      setPrompt(false);
      m.openChooser({
        flowType: "VAULT_SPEND",
        amount: n,
        payeeName: name || payee,
        payeeUpiId: payee,
        category: categories[index],
        rawQr,
      });
      reset();
    } catch {
      notify("Could not authenticate. Try again.");
    } finally {
      pending.current = false;
      if (mounted.current) setAuth(false);
    }
  }
  return (
    <>
      <T bold size={32}>
        Vault UPI
      </T>
      <View style={[s.card, { borderColor: green }]}>
        <Label color={green}>Bank B · {c.bankB_label}</Label>
        <T size={28} bold color={green}>
          {rupees(m.data.balance.B)}
        </T>
        <Hint>
          Verify the recipient and choose your Vault account in the UPI app.
        </Hint>
      </View>
      {(scanner || !!m.qrImage) && (
        <MerchantScanner
          imageUri={m.qrImage}
          setImageUri={m.setQrImage}
          close={() => {
            m.setQrImage("");
            showScanner(false);
          }}
          scan={(q, raw) => {
            setRawQr(raw);
            m.setQrImage("");
            p(q.payee);
            v(q.amount);
            setName(q.name);
            choose(q.index);
            setDetected(q.index);
            reset();
            showScanner(false);
          }}
        />
      )}
      <View style={[s.row, { alignItems: "flex-end" }]}>
        <View style={{ flex: 1 }}>
          <Field
            editable={!auth}
            label="Merchant UPI ID"
            placeholder="merchant@upi"
            value={payee}
            onChangeText={(x) => {
              setRawQr(undefined);
              p(x.trim());
              setName("");
              const category = classify(x.trim());
              choose(category);
              setDetected(category);
              reset();
            }}
          />
        </View>
        <Button
          title="Scan QR"
          disabled={auth}
          onPress={() => showScanner(true)}
        />
      </View>
      {!!name && (
        <View style={[s.card, { borderColor: green }]}>
          <Label color={green}>Merchant name</Label>
          <T bold size={18}>
            {name}
          </T>
          {index >= 0 && (
            <Hint>
              {categories[index]} ·{" "}
              {impulse ? "90-second cool-down" : "Device authentication"}
            </Hint>
          )}
        </View>
      )}
      <Field
        editable={!auth}
        keyboardType="decimal-pad"
        label="Payment amount (₹)"
        value={value}
        onChangeText={(x) => {
          v(x);
          reset();
        }}
      />
      {n > m.data.balance.B && <T color={amber}>Insufficient Vault balance</T>}
      {[0, 3].map((k) => (
        <View key={k} style={s.card}>
          <Label color={k ? amber : green}>
            {k
              ? "Non-essential · 90 seconds"
              : "Essential · device authentication"}
          </Label>
          {categories.slice(k, k + 3).map((name, i) => (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityState={{ checked: index === i + k }}
              disabled={auth || (detected >= 3 && k === 0)}
              onPress={() => {
                choose(i + k);
                reset();
              }}
              style={[
                s.between,
                { minHeight: 46, borderTopWidth: 1, borderColor: line },
              ]}
            >
              <T
                bold={index === i + k}
                color={index === i + k ? (k ? amber : green) : undefined}
                style={{ flex: 1, opacity: detected >= 3 && k === 0 ? 0.5 : 1 }}
              >
                {name}
              </T>
              <View
                style={{
                  width: 16,
                  height: 16,
                  borderWidth: index === i + k ? 6 : 1,
                  borderRadius: 8,
                  borderColor: k ? amber : green,
                }}
              />
            </Pressable>
          ))}
        </View>
      ))}
      {impulse && valid && (
        <View style={[s.card, { borderColor: amber }]}>
          <Label color={amber}>Impulse cool-down</Label>
          <T color={amber} bold size={32}>
            {deadline
              ? Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0")
              : "1:30"}
          </T>
          {c.drip_amount > 0 ? (
            <T bold color={amber}>
              This could delay your goal by{" "}
              {Math.ceil(
                (n * (c.drip_mode === "DAILY" ? 1 : 7)) / c.drip_amount,
              )}{" "}
              days at your current allowance.
            </T>
          ) : (
            <T color={amber}>
              This reduces protected savings by {rupees(n)}. Set a drip amount
              to estimate the delay.
            </T>
          )}
          <Hint>Changing payment details restarts the wait.</Hint>
        </View>
      )}
      {!!message && <T color={amber}>{message}</T>}
      {prompt && (
        <Modal animationType="none" onRequestClose={() => setPrompt(false)}>
          <View
            style={{
              flex: 1,
              backgroundColor: paper,
              padding: 20,
              justifyContent: "center",
            }}
          >
            <View
              style={[
                s.card,
                {
                  borderColor: ink,
                  width: "100%",
                  maxWidth: 480,
                  alignSelf: "center",
                },
              ]}
            >
              <T bold size={24}>
                Confirm Vault Release
              </T>
              <T bold color={green} size={26}>
                {rupees(n)}
              </T>
              {!!name && <T bold>{name}</T>}
              <T selectable>{payee}</T>
              <Hint>
                Confirm the details here. Authorize payment inside your UPI app.
              </Hint>
              <Button
                primary
                title="Choose UPI App"
                onPress={() => submit(true)}
              />
              <Button title="Cancel" onPress={() => setPrompt(false)} />
            </View>
          </View>
        </Modal>
      )}
      <Button
        primary
        busy={auth || m.busy}
        disabled={!valid || !!(impulse && deadline && left)}
        title={
          impulse && !deadline
            ? "Start 90-second cool-down"
            : "Choose UPI App & Pay " + rupees(n)
        }
        onPress={() => submit()}
      />
    </>
  );
}
