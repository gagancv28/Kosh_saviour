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
import { canCheckout } from "../services/razorpayService";
import { secondsLeft, cooldownMs } from "../services/paymentRules";
export function EmergencyVaultScanner({ m }: { m: Treasury }) {
  const [scanner, showScanner] = useState(false),
    [name, setName] = useState(""),
    [detected, setDetected] = useState(-1);
  const [prompt, setPrompt] = useState<"release" | "sandbox" | null>(null),
    [message, notify] = useState("");
  const [receipt, showReceipt] = useState<{
    id: string;
    merchant: string;
    amount: number;
  }>();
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
    setPrompt(null);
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
      if (!confirmed && !impulse && Platform.OS !== "web") {
        const r = await m.authenticatePayment(rupees(n));
        if (!r.success) {
          notify(
            "Authentication required. Unlock with device credentials or biometrics.",
          );
          return;
        }
      }
      if (!mounted.current) return;
      const sandbox = !canCheckout(m.online, n);
      if (!confirmed && (sandbox || Platform.OS === "web")) {
        setPrompt(sandbox ? "sandbox" : "release");
        return;
      }
      if (confirmed && (prompt === "sandbox") !== sandbox) {
        setPrompt(null);
        notify("Connection changed. Review the payment again.");
        return;
      }
      setPrompt(null);
      const result = await m.payVault(
        {
          amountInRupees: n,
          merchantName: name,
          merchantUpiId: payee,
          category: categories[index],
        },
        sandbox,
      );
      if (!result) {
        notify("Checkout closed. No debit recorded.");
        return;
      }
      showReceipt(result);
      reset();
    } catch {
      notify(
        "Test checkout did not complete. Review your ledger before retrying.",
      );
    } finally {
      pending.current = false;
      if (mounted.current) setAuth(false);
    }
  }
  if (receipt)
    return (
      <View style={[s.card, { borderColor: green }]}>
        <Label color={green}>
          {receipt.id
            ? "Razorpay · Test payment successful"
            : "Local sandbox · Simulated"}
        </Label>
        <T bold size={30}>
          {rupees(receipt.amount)}
        </T>
        <T bold>{receipt.merchant}</T>
        {receipt.id && (
          <>
            <Label>Razorpay Payment ID</Label>
            <T color={green} bold selectable>
              {receipt.id}
            </T>
          </>
        )}
        <View style={s.rule} />
        <Label>
          {receipt.id || m.demo
            ? "Updated Vault balance"
            : "Personal balance unchanged"}
        </Label>
        <T size={27} bold color={green}>
          {rupees(m.data.balance.B)}
        </T>
        <Hint>No real money moved.</Hint>
        <Button primary title="View ledger" onPress={() => m.go(3)} />
        <Button
          title="New payment"
          onPress={() => {
            showReceipt(undefined);
            p("");
            v("");
            choose(-1);
            setName("");
            setDetected(-1);
          }}
        />
      </View>
    );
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
          {canCheckout(m.online, n || 1)
            ? "Razorpay test mode"
            : "Local sandbox"}{" "}
          · No money goes to the scanned UPI ID.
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
          scan={(q) => {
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
        <Modal animationType="none" onRequestClose={() => setPrompt(null)}>
          <View
            style={{
              flex: 1,
              backgroundColor: paper,
              justifyContent: "center",
              padding: 20,
            }}
          >
            <View
              style={[
                s.card,
                {
                  borderColor: ink,
                  maxWidth: 480,
                  width: "100%",
                  alignSelf: "center",
                },
              ]}
            >
              <Label color={green}>
                {prompt === "release"
                  ? "Razorpay · Test mode"
                  : "Local sandbox"}
              </Label>
              <T size={24} bold>
                {prompt === "release"
                  ? "Confirm Vault Release"
                  : "Confirm sandbox payment"}
              </T>
              <T bold size={26} color={green}>
                {rupees(n)}
              </T>
              <T>{name || payee}</T>
              {!!name && <Hint>{payee}</Hint>}
              <Hint>
                {prompt === "release"
                  ? "Continue to Razorpay Test Checkout. A successful test updates your local Vault."
                  : m.demo
                    ? "This simulation updates your demo Vault."
                    : "Your personal balances will stay unchanged."}{" "}
                No real money moves.
              </Hint>
              <Button
                primary
                busy={auth}
                title={
                  prompt === "release"
                    ? "Continue to Razorpay"
                    : "Confirm sandbox payment"
                }
                onPress={() => submit(true)}
              />
              <Button
                title="Cancel"
                disabled={auth}
                onPress={() => setPrompt(null)}
              />
            </View>
          </View>
        </Modal>
      )}
      <Button
        busy={auth || m.busy}
        primary
        color={impulse ? amber : green}
        disabled={!valid || !!(impulse && deadline && left)}
        title={
          impulse && !deadline
            ? "Start 90-second cool-down"
            : impulse
              ? canCheckout(m.online, n)
                ? "Pay via Razorpay · Test"
                : "Review sandbox payment"
              : Platform.OS === "web"
                ? "Review Vault release"
                : "Authenticate & pay"
        }
        onPress={() => submit()}
      />
    </>
  );
}
