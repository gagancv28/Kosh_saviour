import React, { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { Treasury } from "../useTreasury";
import {
  balanceDifference,
  money,
  optionalAmount,
  rupees,
  SyncCategory,
  validAmount,
} from "../types";
import { Button, Field, Hint, Label, T, amber, green, ink, s } from "./ui";

export function BalanceSync({ m, close }: { m: Treasury; close: () => void }) {
  const { config, balance } = m.data;
  const [value, setValue] = useState("");
  const [category, choose] = useState<SyncCategory>("IMPULSE");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const actual = optionalAmount(value);
  const entered = !!value.trim();
  const valid = entered && (actual === 0 || validAmount(actual));
  const single = config.account_mode === "SINGLE_ACCOUNT";
  const tracked = single ? money(balance.A + balance.B) : balance.A;
  const diff = valid ? balanceDifference(actual, tracked) : 0;

  async function update() {
    if (!diff || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      if (await m.reconcileBankA(tracked, actual, category)) close();
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <T size={18} bold>
        Tracked in Kosh: {rupees(tracked)}
      </T>
      {single && (
        <Hint>
          Enter the full bank balance, including {rupees(balance.B)} protected
          in your Virtual Vault.
        </Hint>
      )}
      <Field
        label={"Actual Balance in " + config.bankA_label + " (₹)"}
        keyboardType="decimal-pad"
        placeholder={String(tracked)}
        value={value}
        editable={!saving}
        onChangeText={setValue}
      />
      <View style={[s.card, { borderColor: ink }]}>
        <Label>Difference</Label>
        {!entered ? (
          <Hint>Enter your bank balance to preview the adjustment.</Hint>
        ) : !valid ? (
          <T color={amber}>
            Enter ₹0 to ₹9,99,99,999 with up to two decimal places.
          </T>
        ) : (
          <T
            bold
            accessibilityLiveRegion="polite"
            color={diff > 0 ? green : ink}
          >
            {diff < 0
              ? "Unlogged outflow of " +
                rupees(-diff) +
                " will be recorded in Ledger"
              : diff > 0
                ? "Unrecorded inflow of " +
                  rupees(diff) +
                  " will be added to Bank A"
                : "Balances match. No adjustment needed."}
          </T>
        )}
        {single && valid && actual < balance.B && (
          <T color={amber}>
            This uses all Spendable funds and reduces Protected by{" "}
            {rupees(balanceDifference(balance.B, actual))}.
          </T>
        )}
        {diff < 0 && (
          <View
            style={s.row}
            accessibilityRole="radiogroup"
            accessibilityLabel="Spend category"
          >
            {(["IMPULSE", "ESSENTIAL"] as const).map((option) => {
              const selected = category === option;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  disabled={saving}
                  onPress={() => choose(option)}
                  hitSlop={4}
                  style={{
                    flex: 1,
                    minHeight: 38,
                    borderRadius: 20,
                    borderWidth: 1,
                    borderColor: selected ? green : ink,
                    backgroundColor: selected ? green : "white",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <T bold size={13} color={selected ? "white" : ink}>
                    {option === "IMPULSE" ? "Impulse" : "Essential"}
                  </T>
                </Pressable>
              );
            })}
          </View>
        )}
        {diff > 0 && <Hint>This credit won’t start a savings split.</Hint>}
      </View>
      {!!m.error && <T color={amber}>{m.error}</T>}
      <Button
        primary
        busy={saving}
        disabled={!diff || m.busy}
        title="Update Balance"
        onPress={update}
      />
    </>
  );
}
