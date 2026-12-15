import React, { useState } from "react";
import {
  View,
  Pressable,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  LockKeyhole,
  ChevronRight,
  Check,
  X,
} from "lucide-react-native";
import Slider from "@react-native-community/slider";
import { Treasury } from "../useTreasury";
import {
  T,
  Label,
  Hint,
  Button,
  s,
  green,
  line,
  ink,
  Field,
  paper,
  amber,
} from "./ui";
import {
  Tx,
  Item,
  Entry,
  Config,
  amountOf,
  validAmount,
  vaultFraction,
  vaultDepositLabel,
  rupees,
  money,
} from "../types";
import { parseBankSms } from "../services/smsParser";
export function Row({ t, c }: { t: Tx; c: Config }) {
  const credit = t.type === "CREDIT",
    Icon = credit ? ArrowDownLeft : ArrowUpRight;
  return (
    <View
      style={[
        s.row,
        { paddingVertical: 12, borderTopWidth: 1, borderColor: line },
      ]}
    >
      <View
        style={{
          borderWidth: 1,
          borderColor: line,
          padding: 8,
          backgroundColor: "white",
        }}
      >
        <Icon color={credit ? green : ink} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <T bold numberOfLines={1}>
          {t.merchant}
        </T>
        <Hint>
          {new Date(t.timestamp).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
          })}{" "}
          · {t.account === "A" ? c.bankA_label : c.bankB_label} ·{" "}
          {t.spend_category ||
            (t.category === "VAULT_DEPOSIT"
              ? "Vault deposit"
              : t.category === "VAULT_TRANSFER"
                ? "Transfer"
                : credit
                  ? "Income"
                  : t.category === "RECURRING_BILL"
                    ? "Bill"
                    : t.category === "IMPULSE"
                      ? "Impulse"
                      : "Essential")}
        </Hint>
        {(t.razorpay_payment_id || t.source === "sandbox") && (
          <View
            style={{
              alignSelf: "flex-start",
              marginTop: 5,
              borderWidth: 1,
              borderColor: green,
              paddingHorizontal: 5,
              paddingVertical: 2,
            }}
          >
            <T selectable bold color={green} size={11}>
              {t.razorpay_payment_id
                ? "Test · " + t.razorpay_payment_id
                : "Local sandbox"}
            </T>
          </View>
        )}
      </View>
      <T bold size={15} color={credit ? green : ink}>
        {credit ? "+" : "−"}
        {rupees(t.amount)}
      </T>
    </View>
  );
}
type EntryMode = Tx["type"] | "TOP_UP";
function Incoming({
  m,
  close,
  type,
}: {
  m: Treasury;
  close: () => void;
  type: EntryMode;
}) {
  const credit = type === "CREDIT",
    deposit = type === "TOP_UP",
    c = m.data.config;
  const [sms, setSms] = useState(""),
    [log, setLog] = useState(true),
    [value, setAmount] = useState(""),
    [merchant, setMerchant] = useState(""),
    [category, choose] = useState<Entry["category"]>("ESSENTIAL"),
    [busy, wait] = useState(false);
  const pending = React.useRef(false);
  const parsed = parseBankSms(sms);
  const amount = amountOf(value),
    insufficient = type === "DEBIT" && amount > m.data.balance.A;
  const invalidSms = !!sms.trim() && parsed?.type !== type;
  const valid = validAmount(amount) && !insufficient && !invalidSms;
  function parse(text: string) {
    setSms(text);
    const result = parseBankSms(text);
    if (result?.type === type) {
      setAmount(String(result.amount));
      setMerchant(result.merchant);
      choose(credit ? "ESSENTIAL" : result.category);
    } else {
      setAmount("");
      setMerchant("");
      choose("ESSENTIAL");
    }
  }
  async function save() {
    if (!valid || pending.current) return;
    wait(true);
    pending.current = true;
    try {
      if (
        deposit
          ? await m.topUp(amount, merchant, log)
          : await m.ingest({
              type,
              amount,
              category,
              merchant: merchant.trim() || (credit ? "Credit" : "Expense"),
            })
      )
        close();
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  return (
    <Modal onRequestClose={close} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              alignSelf: "center",
              width: "100%",
              maxWidth: 520,
              padding: 20,
              gap: 18,
            }}
          >
            <View style={s.between}>
              <Label>{deposit ? c.bankB_label : c.bankA_label}</Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                onPress={close}
              >
                <X color={ink} />
              </Pressable>
            </View>
            <T bold size={27}>
              {deposit
                ? "Add to Vault (Bank B)"
                : credit
                  ? "Add credit"
                  : "Log spend"}
            </T>
            {deposit ? (
              <Hint>
                Record money already in your Vault. This updates Kosh locally
                and leaves Bank A unchanged.
              </Hint>
            ) : (
              <>
                <Hint>
                  Enter details or paste a {credit ? "credit" : "debit"} alert.
                  Check the amount before saving. Exclude transfers already
                  recorded here.
                </Hint>
                <Field
                  label="Bank SMS or notification · Optional"
                  value={sms}
                  onChangeText={parse}
                  multiline
                  style={{ minHeight: 78, textAlignVertical: "top" }}
                />
                {invalidSms && (
                  <T color={amber}>
                    No clear {credit ? "credit" : "debit"} detected. Check the
                    alert or clear it to enter manually.
                  </T>
                )}
              </>
            )}
            <Field
              label="Amount (₹)"
              value={value}
              keyboardType="decimal-pad"
              onChangeText={setAmount}
            />
            {insufficient && (
              <T color={amber}>
                Insufficient spendable balance · {rupees(m.data.balance.A)}{" "}
                available
              </T>
            )}
            <Field
              label={
                deposit
                  ? "Note / source · Optional"
                  : credit
                    ? "Source · Optional"
                    : "Merchant · Optional"
              }
              placeholder={deposit ? vaultDepositLabel : undefined}
              value={merchant}
              onChangeText={setMerchant}
            />
            {deposit && (
              <>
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
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 1,
                      borderColor: green,
                      backgroundColor: log ? green : "white",
                    }}
                  >
                    {log && <Check color="white" size={16} />}
                  </View>
                  <T style={{ flex: 1 }}>Log in transaction ledger</T>
                </Pressable>
                {!log && (
                  <Hint>
                    Only the balance will be saved. The note will be discarded.
                  </Hint>
                )}
                {!!value.trim() && !valid && (
                  <T color={amber}>
                    Enter ₹0.01 to ₹9,99,99,999 with up to two decimal places.
                  </T>
                )}
              </>
            )}
            {type === "DEBIT" && (
              <View style={{ gap: 8 }}>
                <Label>Spend category</Label>
                {(
                  [
                    ["ESSENTIAL", "Essential"],
                    ["RECURRING_BILL", "Recurring Bill"],
                    ["IMPULSE", "Impulse"],
                  ] as const
                ).map(([id, label]) => (
                  <Button
                    key={id}
                    title={label}
                    active={category === id}
                    onPress={() => choose(id)}
                  />
                ))}
              </View>
            )}
            {!!m.error && <T color={amber}>{m.error}</T>}
            <Button
              title={
                deposit
                  ? `Add ${rupees(valid ? amount : 0)} to Vault`
                  : credit
                    ? "Add & calculate split"
                    : "Save expense"
              }
              disabled={!valid}
              primary
              busy={busy}
              onPress={save}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
function Split({ m, q }: { m: Treasury; q: Item }) {
  const [n, set] = useState(q.final_lock);
  const lock = q.kind === "LOCK",
    c = m.data.config;
  React.useEffect(() => {
    set(q.final_lock);
  }, [q.final_lock]);
  if (q.launched)
    return (
      <View style={[s.card, { borderColor: ink }]}>
        <Label>Payment review</Label>
        <T bold size={24}>
          {rupees(q.final_lock)} → {q.payee}
        </T>
        <Hint>
          {Platform.OS === "web"
            ? "Complete this transfer in your UPI app. "
            : ""}
          Verify the payment from {lock ? c.bankA_label : c.bankB_label} in your
          UPI history before marking it paid.
        </Hint>
        {!m.demo && (
          <Button
            primary
            disabled={m.busy}
            title="I verified payment"
            onPress={() => m.resolve(q.id, true)}
          />
        )}
        <Button
          disabled={m.busy}
          title="Not paid"
          onPress={() => m.resolve(q.id, false, true)}
        />
      </View>
    );
  return (
    <View style={[s.card, { borderColor: ink, gap: 15 }]}>
      <View style={s.between}>
        <Label color={green}>{lock ? "Pending split" : "Drip due"}</Label>
        <T bold>{rupees(q.credit_amount)}</T>
      </View>
      {lock && (
        <>
          <View style={s.between}>
            {[money(q.credit_amount - n), n].map((v, i) => (
              <View
                key={i}
                style={{ flex: 1, alignItems: i ? "flex-end" : "flex-start" }}
              >
                <Hint>
                  {i ? "Lock in " + c.bankB_label : "Keep in " + c.bankA_label}
                </Hint>
                <T
                  size={24}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  color={i ? green : ink}
                  bold
                >
                  {rupees(v)}
                </T>
              </View>
            ))}
          </View>
          <Slider
            accessibilityLabel="Amount to lock in vault"
            accessibilityValue={{ text: rupees(n) }}
            minimumValue={0}
            maximumValue={q.credit_amount}
            value={n}
            minimumTrackTintColor={green}
            maximumTrackTintColor={line}
            thumbTintColor={green}
            style={{ height: 40 }}
            onValueChange={(v) => set(money(v))}
          />
          <View style={s.between}>
            <T size={12} bold>
              Suggested {rupees(q.recommended_lock)}
            </T>
            <Hint>{Math.round(q.confidence * 100)}% confidence</Hint>
          </View>
          <T size={13} color={green} style={{ lineHeight: 21 }}>
            {q.reason}
          </T>
          {n > q.recommended_lock && (
            <T color={amber}>
              You’re keeping less than suggested for expenses.
            </T>
          )}
        </>
      )}
      <Hint>
        Pay from {lock ? c.bankA_label : c.bankB_label} to {q.payee}
        {m.demo ? " · Sandbox only" : ""}
      </Hint>
      {n > (lock ? m.data.balance.A : m.data.balance.B) && (
        <T color={amber}>
          {lock
            ? "Insufficient spendable balance"
            : "Insufficient Vault balance"}
        </T>
      )}
      {!m.online && lock ? (
        <Button
          primary
          title={
            q.trained && n === q.final_lock
              ? "Split saved offline"
              : "Confirm " + rupees(n) + " offline"
          }
          disabled={
            !n || n > m.data.balance.A || (!!q.trained && n === q.final_lock)
          }
          onPress={() => m.confirm(q.id, n)}
        />
      ) : (
        <Button
          primary
          title={(lock ? "Lock " : "Release ") + rupees(n) + " via UPI"}
          busy={m.busy}
          disabled={
            !m.online || !n || n > (lock ? m.data.balance.A : m.data.balance.B)
          }
          onPress={() => m.pay(q.id, n)}
        />
      )}
      <Button
        title={lock ? "Keep all in " + c.bankA_label : "Skip release"}
        disabled={m.busy}
        onPress={() => m.resolve(q.id, false)}
      />
    </View>
  );
}
export function Home({ m }: { m: Treasury }) {
  const [modal, show] = useState<EntryMode | null>(null);
  const { balance: b, config: c, rows, queue } = m.data;
  const share = vaultFraction(b);
  return (
    <>
      <View style={s.between}>
        <T size={33} bold>
          Treasury
        </T>
        <Label>
          {new Date().toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}
        </Label>
      </View>
      <View style={[s.row, { alignItems: "stretch" }]}>
        {(["A", "B"] as const).map((k, i) => {
          const Icon = i ? LockKeyhole : Wallet,
            color = i ? green : ink;
          return (
            <View
              key={k}
              style={[
                s.card,
                { flex: 1, padding: 13, borderColor: i ? green : line, gap: 6 },
              ]}
            >
              <View style={[s.between, { marginBottom: 9 }]}>
                <Label color={color}>Bank {k}</Label>
                <Icon size={18} color={color} />
              </View>
              <T bold size={12} color={color}>
                {i ? "Vault protected" : "Spendable"}
              </T>
              <T
                numberOfLines={1}
                adjustsFontSizeToFit
                bold
                color={color}
                size={25}
              >
                {rupees(b[k])}
              </T>
              <T size={12} color={color} numberOfLines={1}>
                {i ? c.bankB_label : c.bankA_label}
              </T>
              {k === "B" && (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={4}
                  onPress={() => {
                    m.setError("");
                    show("TOP_UP");
                  }}
                  style={({ pressed }) => ({
                    marginTop: 4,
                    minHeight: 36,
                    borderWidth: 1,
                    borderColor: green,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.65 : 1,
                  })}
                >
                  <T bold color={green} size={13}>
                    + Top up
                  </T>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 2 }}>
          {Array.from({ length: 48 }, (_, i) => (
            <View
              key={i}
              style={{
                height: 12,
                flex: 1,
                backgroundColor: i < Math.round(48 * share) ? green : line,
              }}
            />
          ))}
        </View>
        <View style={s.between}>
          <Hint>{Math.round(share * 100)}% in vault</Hint>
          <Hint>Ledger total · {rupees(money(b.A + b.B))}</Hint>
        </View>
      </View>
      {queue[0] && <Split key={queue[0].id} m={m} q={queue[0]} />}
      <View style={{ gap: 10 }}>
        <Button
          title="+ Add Credit / Bank SMS"
          primary
          onPress={() => {
            m.setError("");
            show("CREDIT");
          }}
        />
        <Button
          title="+ Log Spend / Debit SMS"
          onPress={() => {
            m.setError("");
            show("DEBIT");
          }}
        />
      </View>
      {modal && <Incoming type={modal} m={m} close={() => show(null)} />}
      <View>
        <View style={[s.between, { marginBottom: 12 }]}>
          <T bold size={19}>
            Recent activity
          </T>
          <Pressable hitSlop={10} onPress={() => m.go(3)} style={s.row}>
            <T size={12} color={green} bold>
              All entries
            </T>
            <ChevronRight size={15} color={green} />
          </Pressable>
        </View>
        {rows.slice(0, 4).map((t) => (
          <Row key={t.id} c={c} t={t} />
        ))}
        {!rows.length && (
          <Hint>Add a credit or log an expense to start your ledger.</Hint>
        )}
      </View>
    </>
  );
}
