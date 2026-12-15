import React, { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Check, X } from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import type { Treasury } from "../useTreasury";
import { Item, amountOf, validAmount, validUpi, rupees } from "../types";
import { vaultRequest } from "../services/paymentRules";
import {
  Button,
  Field,
  Hint,
  Label,
  T,
  s,
  amber,
  ink,
  paper,
  green,
} from "./ui";

type Props = { m: Treasury; close: () => void };
export function FundingReview({
  m,
  q,
  close,
}: {
  m: Treasury;
  q: Item;
  close?: () => void;
}) {
  const sandbox = q.kind === "SANDBOX_TRANSFER";
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function finish(paid: boolean) {
    if (pending.current || m.busy) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await m.resolve(q.id, paid)) close?.();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={[s.card, { borderColor: ink }]}>
      <Label color={sandbox ? amber : green}>
        {sandbox ? "Sandbox transfer" : "Verify UPI transfer"}
      </Label>
      <T bold size={30}>
        {rupees(q.final_lock)}
      </T>
      <T bold>
        {m.data.config.bankA_label} → {m.data.config.bankB_label}
      </T>
      <T selectable color={green}>
        {q.payee}
      </T>
      <Hint>
        {q.reason
          ? "This transfer will appear in your ledger."
          : "Only your balances will be updated."}
      </Hint>
      <T color={amber}>
        {sandbox
          ? "No money moves. Confirming simulates the transfer in your local balances."
          : "Check that your UPI app shows a successful payment from Bank A to this Vault before confirming."}
      </T>
      <Button
        primary
        disabled={busy || m.busy || q.final_lock > m.data.balance.A}
        title={sandbox ? "Confirm sandbox transfer" : "I verified payment"}
        onPress={() => finish(true)}
      />
      <Button
        disabled={busy || m.busy}
        title={sandbox ? "Cancel" : "Not paid"}
        onPress={() => finish(false)}
      />
    </View>
  );
}
function FromBank({ m, close }: Props) {
  const { config: c, balance } = m.data;
  const [value, setValue] = useState(""),
    [note, setNote] = useState(""),
    [log, setLog] = useState(true);
  const amount = amountOf(value),
    insufficient = amount > balance.A;
  const [copy, setCopy] = useState("");
  const blocked = m.data.queue.some((q) => q.launched);
  return (
    <>
      <View style={[s.card, { borderColor: ink }]}>
        <Label>From</Label>
        <T bold>
          {c.bankA_label} (Spendable) · Available: {rupees(balance.A)}
        </T>
        <View style={s.rule} />
        <Label color={green}>To</Label>
        <T selectable bold color={green}>
          {c.bankB_label} ({c.bankB_upi_id})
        </T>
      </View>
      <View style={{ gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          hitSlop={6}
          style={{
            alignSelf: "flex-start",
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderWidth: 1,
            borderColor: ink,
            backgroundColor: "white",
          }}
          onPress={async () => {
            try {
              if (await Clipboard.setStringAsync(c.bankB_upi_id)) {
                setCopy("Copied");
                return;
              }
            } catch {}
            setCopy("Select the UPI ID above to copy it.");
          }}
        >
          <T bold size={13}>
            Copy Bank B UPI ID
          </T>
        </Pressable>
        {!!copy && <Hint>{copy}</Hint>}
        <Hint>Or paste {c.bankB_upi_id} directly inside GPay / PhonePe</Hint>
      </View>
      <Field
        label="Amount (₹)"
        value={value}
        onChangeText={setValue}
        keyboardType="decimal-pad"
      />
      {insufficient ? (
        <T accessibilityLiveRegion="polite" color={amber}>
          Insufficient balance in {c.bankA_label} ({rupees(balance.A)}{" "}
          available)
        </T>
      ) : (
        !!value.trim() &&
        !validAmount(amount) && (
          <T color={amber}>
            Enter a positive amount with up to two decimal places.
          </T>
        )
      )}
      <Field
        label="Note · Optional"
        placeholder="Manual Vault Transfer"
        value={note}
        maxLength={120}
        onChangeText={setNote}
      />
      {Platform.OS === "web" ? (
        <Hint>
          Razorpay Test Checkout updates your local ledger only. No money moves
          between bank accounts.
        </Hint>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: log }}
          onPress={() => setLog((v) => !v)}
          style={[s.row, { minHeight: 44 }]}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderWidth: 1,
              borderColor: green,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: log ? green : "white",
            }}
          >
            {log && <Check size={16} color="white" />}
          </View>
          <T style={{ flex: 1 }}>Log in transaction ledger</T>
        </Pressable>
      )}
      {blocked && (
        <T color={amber}>Review the pending payment on Home first.</T>
      )}
      <Button
        primary
        busy={m.busy}
        title={
          "Transfer " + rupees(validAmount(amount) ? amount : 0) + " to Vault"
        }
        disabled={blocked || !validAmount(amount) || insufficient}
        onPress={() => {
          if (Platform.OS === "web") close();
          void m.fundVault(amount, note, log);
        }}
      />
    </>
  );
}
function Receive({ m, close }: Props) {
  const { bankB_label: label, bankB_upi_id: payee } = m.data.config;
  const [value, setValue] = useState(""),
    [note, setNote] = useState(""),
    [received, setReceived] = useState(""),
    [prompt, setPrompt] = useState(false),
    [busy, setBusy] = useState(false),
    [copy, setCopy] = useState("");
  const pending = useRef(false);
  const { width } = useWindowDimensions();
  const open = !value.trim(),
    amount = amountOf(value),
    valid = open || validAmount(amount);
  const total = open ? amountOf(received) : amount;
  async function confirm() {
    if (!valid || pending.current) return;
    if (open && !prompt) {
      setPrompt(true);
      return;
    }
    if (!validAmount(total)) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await m.receiveVault(total, note)) close();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function copyId() {
    try {
      if (await Clipboard.setStringAsync(payee)) {
        setCopy("Copied");
        return;
      }
    } catch {}
    setCopy("Select the UPI ID above to copy it.");
  }
  return (
    <>
      <Field
        label="Request Amount (₹) · Optional"
        keyboardType="decimal-pad"
        value={value}
        onChangeText={(v) => {
          setValue(v);
          setPrompt(false);
          setReceived("");
        }}
      />
      <Field
        label="Sender / Note · Optional"
        placeholder="Split from friend"
        maxLength={120}
        value={note}
        onChangeText={setNote}
      />
      {valid ? (
        <View
          style={[s.card, { borderColor: ink, alignItems: "center", gap: 8 }]}
        >
          <Label color={green}>{open ? "Open amount" : rupees(amount)}</Label>
          <View style={{ padding: 22, backgroundColor: "white" }}>
            <QRCode
              value={vaultRequest(payee, label, open ? undefined : amount)}
              size={Math.max(120, Math.min(224, width - 124))}
              color="#000000"
              backgroundColor="#FFFFFF"
              ecl="M"
            />
          </View>
          <T bold size={18}>
            {label}
          </T>
          <T color={green} selectable>
            {payee}
          </T>
          <Pressable
            accessibilityRole="button"
            onPress={copyId}
            style={{
              borderWidth: 1,
              borderColor: ink,
              paddingHorizontal: 14,
              paddingVertical: 9,
            }}
          >
            <T bold size={13}>
              Copy UPI ID
            </T>
          </Pressable>
          {!!copy && <Hint>{copy}</Hint>}
        </View>
      ) : (
        <T color={amber}>
          Enter a positive amount with up to two decimal places or leave it
          blank.
        </T>
      )}
      <Hint>
        {m.demo
          ? "Sample UPI ID. Use only for demonstration."
          : "Verify the credit in Bank B before confirming. Kosh cannot check your bank statement."}
      </Hint>
      {prompt && (
        <Field
          autoFocus
          label="Amount received (₹)"
          keyboardType="decimal-pad"
          value={received}
          onChangeText={setReceived}
        />
      )}
      <Button
        primary
        busy={busy}
        disabled={!valid || (prompt && !validAmount(total))}
        title={
          validAmount(total)
            ? "Confirm " + rupees(total) + " Received in Vault"
            : "Confirm amount received in Vault"
        }
        onPress={confirm}
      />
    </>
  );
}
export function VaultFunding({ m, close }: Props) {
  const [receive, setReceive] = useState(false);
  const review = m.data.queue.find(
    (q) => q.kind === "MANUAL" || q.kind === "SANDBOX_TRANSFER",
  );
  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: "100%",
              maxWidth: 520,
              alignSelf: "center",
              padding: 20,
              gap: 16,
            }}
          >
            <View style={s.between}>
              <T bold size={25} style={{ flex: 1 }}>
                Fund Vault (Bank B)
              </T>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                onPress={close}
              >
                <X color={ink} />
              </Pressable>
            </View>
            {review ? (
              <FundingReview m={m} q={review} close={close} />
            ) : (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    borderWidth: 1,
                    borderColor: ink,
                  }}
                >
                  {["From Bank A", "Receive via QR"].map((title, i) => {
                    const selected = receive === !!i;
                    return (
                      <Pressable
                        key={title}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        disabled={m.busy}
                        onPress={() => {
                          m.setError("");
                          setReceive(!!i);
                        }}
                        style={{
                          flex: 1,
                          alignItems: "center",
                          justifyContent: "center",
                          minHeight: 48,
                          backgroundColor: selected ? green : "white",
                        }}
                      >
                        <T bold color={selected ? "white" : ink}>
                          {title}
                        </T>
                      </Pressable>
                    );
                  })}
                </View>
                {!validUpi(m.data.config.bankB_upi_id) ? (
                  <T color={amber}>
                    Set your Vault UPI ID in Drip &amp; Rules.
                  </T>
                ) : receive ? (
                  <Receive m={m} close={close} />
                ) : (
                  <FromBank m={m} close={close} />
                )}
              </>
            )}
            {!!m.error && <T color={amber}>{m.error}</T>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
