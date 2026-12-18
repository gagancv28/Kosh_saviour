import React, { useMemo, useState } from "react";
import {
  FlatList,
  View,
  Modal,
  Pressable,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { getDocumentAsync } from "expo-document-picker";
import { File as ExpoFile, Paths } from "expo-file-system";
import { X } from "lucide-react-native";
import type { Treasury } from "../useTreasury";
import {
  Candidate,
  duplicates,
  parseAlert,
  parseStatement,
} from "../services/autoLedgerIngestor";
import { rupees } from "../types";
import {
  T,
  Label,
  Button,
  Hint,
  Choices,
  Field,
  s,
  green,
  amber,
  paper,
  ink,
} from "./ui";
const tabs = ["Paste Bank SMS", "Upload Bank CSV"];
const categories = ["ESSENTIAL", "RECURRING_BILL", "IMPULSE"] as const;
const names = ["Essential", "Recurring Bill", "Impulse"];
function Check({
  checked,
  toggle,
  title,
  disabled = false,
}: {
  checked: boolean;
  toggle: () => void;
  title: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={toggle}
      style={[s.row, { minHeight: 44 }]}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderWidth: 1,
          borderColor: ink,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked && (
          <View style={{ width: 12, height: 12, backgroundColor: green }} />
        )}
      </View>
      <T bold style={{ flex: 1 }}>
        {title}
      </T>
    </Pressable>
  );
}
type Row = Candidate & { selected: boolean };
export function ImportLedger({ m, close }: { m: Treasury; close: () => void }) {
  const [tab, select] = useState(tabs[0]),
    [text, change] = useState(""),
    [rows, set] = useState<Row[]>([]),
    [message, show] = useState(""),
    [busy, wait] = useState(false),
    [adjust, toggle] = useState(false);
  const csv = tab === tabs[1],
    c = m.data.config;
  const flags = useMemo(() => duplicates(rows, m.data), [rows, m.data]);
  const selected = rows.filter((r, i) => !flags[i] && r.selected);
  function preview(items: Candidate[], skipped: number) {
    set(items.map((t) => ({ ...t, selected: true })));
    show(
      !items.length
        ? "No valid transactions found."
        : skipped
          ? skipped + " unrecognized or sensitive rows skipped."
          : "",
    );
  }
  async function pick() {
    wait(true);
    show("");
    set([]);
    toggle(false);
    try {
      const result = await getDocumentAsync({
        type:
          Platform.OS === "web"
            ? ".csv"
            : [
                "text/csv",
                "text/plain",
                "application/csv",
                "application/vnd.ms-excel",
                "text/comma-separated-values",
              ],
        copyToCacheDirectory: true,
        base64: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      try {
        if (!/\.csv$/i.test(file.name)) throw Error("Select a CSV file.");
        if ((file.size ?? 0) > 5 * 1024 * 1024)
          throw Error("Split this statement into CSV files under 5 MB.");
        const data = file.file
          ? await file.file.text()
          : await new ExpoFile(file.uri).text();
        const { items, skipped } = parseStatement(c, data);
        preview(items, skipped);
      } finally {
        if (Platform.OS === "web") URL.revokeObjectURL(file.uri);
        else if (file.uri.startsWith(Paths.cache.uri))
          new ExpoFile(file.uri).delete();
      }
    } catch (e) {
      show(e instanceof Error ? e.message : "Could not read the file.");
    } finally {
      wait(false);
    }
  }
  function update(i: number, values: Partial<Row>) {
    set((prev) => prev.map((r, j) => (j === i ? { ...r, ...values } : r)));
  }
  return (
    <Modal animationType="slide" onRequestClose={() => !busy && close()}>
      <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            style={{
              flex: 1,
              width: "100%",
              maxWidth: 580,
              alignSelf: "center",
              padding: 16,
              gap: 10,
            }}
          >
            <View style={s.between}>
              <T bold size={21} style={{ flex: 1 }}>
                Import SMS / Statement
              </T>
              <Pressable
                disabled={busy}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
              >
                <X color={ink} />
              </Pressable>
            </View>
            <Choices
              options={tabs}
              value={tab}
              select={(v) => {
                if (busy || tab === v) return;
                select(v);
                set([]);
                show("");
                toggle(false);
                m.setError("");
              }}
            />
            <FlatList
              data={rows}
              keyExtractor={(r) => r.id}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 12, paddingBottom: 10 }}
              ListHeaderComponent={
                <View style={{ gap: 10 }}>
                  {csv ? (
                    <>
                      <Hint>
                        Choose a CSV with Date, Narration or Description, and
                        Debit or Credit columns. Dates use day first or ISO
                        format.
                      </Hint>
                      <Button
                        disabled={busy}
                        title="Choose CSV file"
                        onPress={pick}
                      />
                    </>
                  ) : (
                    <>
                      <Field
                        label="Bank SMS · Separate alerts with a blank line"
                        multiline
                        placeholder="INR 240 debited at ZOMATO"
                        value={text}
                        onChangeText={(v) => {
                          change(v);
                          set([]);
                          show("");
                        }}
                        style={{ height: 105, textAlignVertical: "top" }}
                      />
                      <Button
                        title="Preview alerts"
                        disabled={busy || !text.trim()}
                        onPress={() => {
                          const parts = text.trim().split(/\r?\n\s*\r?\n/);
                          const items = parts
                            .map((s) => parseAlert(c, s))
                            .filter((r): r is Candidate => !!r);
                          preview(items, parts.length - items.length);
                        }}
                      />
                    </>
                  )}
                  {!!message && <T color={amber}>{message}</T>}
                  {!!rows.length && (
                    <>
                      <Hint>
                        Review accounts and categories.{" "}
                        {flags.filter(Boolean).length} duplicate or pending rows
                        excluded.{" "}
                        {csv ? "" : "Selected SMS rows update balances."}{" "}
                        Imports never trigger a split.
                      </Hint>
                      <Button
                        title={
                          selected.length ? "Clear selection" : "Select all"
                        }
                        onPress={() =>
                          set(
                            rows.map((r) => ({
                              ...r,
                              selected: !selected.length,
                            })),
                          )
                        }
                      />
                    </>
                  )}
                </View>
              }
              renderItem={({ item: r, index: i }) => (
                <View
                  style={[
                    s.card,
                    { borderColor: r.selected && !flags[i] ? green : ink },
                  ]}
                >
                  <Check
                    title={r.merchant}
                    checked={r.selected && !flags[i]}
                    disabled={!!flags[i]}
                    toggle={() => update(i, { selected: !r.selected })}
                  />
                  <View style={s.between}>
                    <Label color={r.type === "CREDIT" ? green : ink}>
                      {r.type}
                    </Label>
                    <T bold size={18}>
                      {rupees(r.amount)}
                    </T>
                  </View>
                  <Hint>
                    {new Date(r.timestamp).toLocaleString("en-IN")} · Bank{" "}
                    {r.account}
                  </Hint>
                  {!!flags[i] && <T color={amber}>{flags[i]} · Skipped</T>}
                  {c.account_mode === "TWO_ACCOUNT" && (
                    <Choices
                      options={["Bank A", "Bank B"]}
                      value={"Bank " + r.account}
                      select={(a) =>
                        update(i, { account: a === "Bank B" ? "B" : "A" })
                      }
                    />
                  )}
                  <Choices
                    options={names}
                    value={names[categories.findIndex((x) => x === r.category)]}
                    select={(v) =>
                      update(i, { category: categories[names.indexOf(v)] })
                    }
                  />
                </View>
              )}
            />
            {csv && (
              <Check
                title="Also adjust account balance by imported net total"
                checked={adjust}
                toggle={() => toggle(!adjust)}
              />
            )}
            {!!m.error && <T color={amber}>{m.error}</T>}
            <Button
              primary
              title={"Import " + selected.length + " Transactions"}
              disabled={!selected.length}
              busy={busy}
              onPress={async () => {
                wait(true);
                try {
                  if (await m.importRows(selected, !csv || adjust)) close();
                } finally {
                  wait(false);
                }
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
