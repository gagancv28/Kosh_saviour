import { getInstalledUpiApps, isAvailable } from "../../modules/kosh-tracker";
import React, { useState, useRef, useEffect } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import {
  apps,
  copyAndOpenHint,
  copyText,
  isMerchantQr,
  NamedApp,
  webHomeLink,
} from "../services/upiService";
import { samples } from "../services/merchantQr";
import { rupees } from "../types";
import type { Treasury } from "../useTreasury";
import {
  Button,
  Field,
  Hint,
  Label,
  T,
  s,
  amber,
  green,
  ink,
  paper,
} from "./ui";

export function UpiAppChooserModal({ m }: { m: Treasury }) {
  const { config: c, pending } = m.data;
  const p = m.chooser ?? pending!;
  const merchant = isMerchantQr(p);
  const [selected, select] = useState<NamedApp | undefined>(
    () => apps.find((a) => a.name === c.last_upi_app)?.name,
  );
  const [installed, detect] = useState<string[] | null>(null),
    [more, expand] = useState(false);
  useEffect(() => {
    if (isAvailable())
      void getInstalledUpiApps()
        .then(detect)
        .catch(() => detect(null));
  }, []);
  const visibleApps = installed
    ? [
        ...apps.filter((a) => installed.includes(a.pkg)),
        ...(more || !installed.length
          ? apps.filter((a) => !installed.includes(a.pkg))
          : []),
      ]
    : apps;
  const [utr, setUtr] = useState(""),
    [feedback, setFeedback] = useState("");
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    setFeedback("");
  }, [!!m.chooser]);
  const source =
    p.flowType === "VAULT_SPEND"
      ? c.account_mode === "SINGLE_ACCOUNT"
        ? "Pay from " + c.bankA_label + " · Virtual Vault"
        : "Pay from " + c.bankB_label + " (Vault)"
      : p.flowType === "DRIP"
        ? "Release " + c.bankB_label + " → " + c.bankA_label
        : "Transfer " + c.bankA_label + " → " + c.bankB_label;
  const invalid = !!utr && !/^\d{12}$/.test(utr);
  function close() {
    if (!m.busy && m.chooser) {
      m.setError("");
      m.choose(undefined);
    }
  }
  async function copy(amount: boolean) {
    try {
      if (amount) {
        await copyText(p.amount.toFixed(2));
        setFeedback("Copied · " + rupees(p.amount));
      } else setFeedback(await copyAndOpenHint(p));
    } catch {
      setFeedback("Copy unavailable. Select the UPI ID or amount above.");
    }
  }
  const showBanner = !!m.copyBanner && (!m.chooser || m.busy);
  const retryApp = m.chooser
    ? selected
    : apps.find((a) => a.name === pending?.selectedApp)?.name;
  const copyActions = (
    <>
      <View style={s.row}>
        {["Copy UPI ID", "Copy Amount"].map((title, i) => (
          <Pressable
            accessibilityRole="button"
            key={title}
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor: ink,
              padding: 10,
              alignItems: "center",
            }}
            onPress={() => copy(!!i)}
          >
            <T bold size={13}>
              {title}
            </T>
          </Pressable>
        ))}
      </View>
      {!!feedback && (
        <T color={green} accessibilityLiveRegion="polite">
          {feedback}
        </T>
      )}
    </>
  );
  return (
    <Modal onRequestClose={close} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: "100%",
              maxWidth: 540,
              alignSelf: "center",
              padding: 18,
              gap: 14,
            }}
          >
            <View style={s.between}>
              <View style={{ flex: 1 }}>
                <Label color={green}>{source}</Label>
              </View>
              {!!m.chooser && (
                <Pressable
                  disabled={m.busy}
                  onPress={close}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  hitSlop={10}
                >
                  <X color={ink} />
                </Pressable>
              )}
            </View>
            {showBanner && (
              <View style={[s.card, { borderColor: green }]}>
                <T bold color={green} accessibilityLiveRegion="polite">
                  {m.copyBanner}
                </T>
                {copyActions}
                {Platform.OS === "web" && retryApp && (
                  <>
                    <a
                      href={webHomeLink(retryApp)}
                      style={{
                        display: "block",
                        padding: 12,
                        backgroundColor: "#FFFFFF",
                        border: "1px solid " + green,
                        color: green,
                        textAlign: "center",
                        fontFamily: "Inter_700Bold, sans-serif",
                        fontSize: 14,
                        textDecoration: "none",
                      }}
                    >
                      Tap again to launch {retryApp}
                    </a>
                    <Hint>
                      If Chrome stays on this page, switch to {retryApp} from
                      your home screen and paste the UPI ID.
                    </Hint>
                    <Hint>
                      On some Android phones, Chrome restricts opening apps like
                      BHIM, CRED or Amazon Pay without a payment link.
                    </Hint>
                  </>
                )}
              </View>
            )}
            {m.chooser ? (
              <>
                <T bold size={25}>
                  Choose UPI App
                </T>
                <View style={[s.card, { borderColor: ink, gap: 5 }]}>
                  <Label color={green}>
                    {merchant ? "Merchant QR" : "Personal UPI ID"}
                  </Label>
                  <T bold size={18}>
                    {p.payeeName}
                  </T>
                  <T selectable>{p.payeeUpiId}</T>
                  <T bold selectable size={30} color={green}>
                    {rupees(p.amount)}
                  </T>
                </View>
                {samples.some(([, raw]) => raw === p.rawQr) ? (
                  <T bold color={amber}>
                    Sample QR. Do not authorize a payment to this example
                    recipient.
                  </T>
                ) : (
                  m.demo && (
                    <T bold color={amber}>
                      Sample ledger. UPI apps can still send real money. Check
                      the recipient before authorizing.
                    </T>
                  )
                )}
                {pending && (
                  <T color={amber}>
                    Check your UPI history first to avoid paying twice.
                  </T>
                )}
                {!merchant && (
                  <Hint>
                    Select an app. Paste the copied UPI ID and enter{" "}
                    {rupees(p.amount)} there.
                  </Hint>
                )}
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    rowGap: 10,
                  }}
                >
                  {visibleApps.map((a) => {
                    const last = c.last_upi_app === a.name;
                    const active = !merchant && selected === a.name;
                    return (
                      <Pressable
                        accessibilityRole={merchant ? "button" : "radio"}
                        accessibilityState={
                          merchant ? undefined : { checked: active }
                        }
                        key={a.name}
                        disabled={m.busy}
                        onPress={() =>
                          merchant ? m.handoff(a.name) : select(a.name)
                        }
                        style={({ pressed }) => ({
                          width: "48.5%",
                          backgroundColor: "white",
                          borderWidth: 1,
                          borderColor: active ? green : ink,
                          minHeight: 65,
                          padding: 12,
                          gap: 3,
                          justifyContent: "center",
                          opacity: pressed ? 0.65 : 1,
                        })}
                      >
                        <T bold size={16} color={active ? green : ink}>
                          {a.name}
                        </T>
                        {active && <Label color={green}>Selected</Label>}
                        {installed?.includes(a.pkg) && (
                          <Label color={green}>Installed</Label>
                        )}
                        {last && <Label color={green}>LAST USED</Label>}
                      </Pressable>
                    );
                  })}
                </View>
                {installed &&
                  installed.length > 0 &&
                  installed.length < apps.length && (
                    <Button
                      title={more ? "Show installed only" : "Show more apps"}
                      onPress={() => expand(!more)}
                    />
                  )}
                {installed?.length === 0 && (
                  <Hint>
                    No supported apps detected. Copy the UPI ID to pay manually.
                  </Hint>
                )}
                {merchant && c.last_upi_app === "Any UPI App" && (
                  <Label color={green}>Last used · Default picker</Label>
                )}
                {merchant ? (
                  <Button
                    primary
                    busy={m.busy}
                    title="Open Default UPI App Picker"
                    onPress={() => m.handoff("Any UPI App")}
                  />
                ) : (
                  <>
                    <Button
                      primary
                      busy={m.busy}
                      disabled={
                        !selected ||
                        !visibleApps.some((a) => a.name === selected)
                      }
                      title="Copy UPI ID & Open App"
                      onPress={() => selected && m.handoff(selected)}
                    />
                    <Pressable
                      accessibilityRole="link"
                      disabled={m.busy}
                      style={{ alignItems: "center", paddingVertical: 8 }}
                      onPress={() => m.handoff(selected ?? "Any UPI App", true)}
                    >
                      <T size={13} style={{ textDecorationLine: "underline" }}>
                        Try direct UPI link anyway
                      </T>
                    </Pressable>
                  </>
                )}
              </>
            ) : (
              pending && (
                <View style={[s.card, { borderColor: ink }]}>
                  <T bold size={23}>
                    Confirm UPI Payment · {rupees(p.amount)} to {p.payeeName}
                  </T>
                  <T selectable>{p.payeeUpiId}</T>
                  <Label color={green}>{pending.selectedApp}</Label>
                  <Hint>
                    Check the final status in your UPI app. Only confirm a
                    successful payment. If it is pending, wait before trying
                    again.
                  </Hint>
                  <Field
                    label="12-digit UTR / UPI Ref ID (optional)"
                    keyboardType="number-pad"
                    value={utr}
                    onChangeText={setUtr}
                  />
                  {invalid && (
                    <T color={amber}>Enter 12 digits or leave this blank.</T>
                  )}
                  <Button
                    primary
                    title="Yes, Paid — Update Balance"
                    disabled={invalid}
                    busy={m.busy}
                    onPress={() => m.finishPayment(true, utr)}
                  />
                  <Button
                    title="Try Another UPI App"
                    disabled={m.busy}
                    onPress={() => {
                      m.setError("");
                      setUtr("");
                      m.choose(pending);
                    }}
                  />
                  <Button
                    title="Payment Failed / Cancelled"
                    disabled={m.busy}
                    onPress={() => m.finishPayment(false, "")}
                  />
                </View>
              )
            )}
            {!!m.error && (
              <T color={amber} accessibilityLiveRegion="polite">
                {m.error}
              </T>
            )}
            {!showBanner && (
              <View style={s.card}>
                <Hint>
                  If GPay/PhonePe declines a personal UPI link for security
                  reasons, copy the UPI ID and pay directly inside the app.
                </Hint>
                {copyActions}
                {!!m.chooser && (
                  <Button
                    disabled={m.busy}
                    title="Pay manually and review"
                    onPress={() => m.handoff("Manual")}
                  />
                )}
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
