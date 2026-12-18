import { ImportLedger } from "./ImportLedger";
import React, { useState } from "react";
import { View } from "react-native";
import { analyzeExpenditure, realizedSaveRatio } from "../ml/adaptiveSplitter";
import { Treasury } from "../useTreasury";
import { rupees } from "../types";
import { Row } from "./Home";
import { T, s, green, Label, Choices, Hint, Button } from "./ui";
export function Ledger({ m }: { m: Treasury }) {
  const [importing, setImporting] = useState(false);
  const [filter, select] = useState("All"),
    [limit, more] = useState(30);
  const { rows, weights: w } = m.data,
    a = analyzeExpenditure(rows);
  const actual = realizedSaveRatio(rows);
  const tx = rows.filter(
    (t) => filter === "All" || t.type === filter.toUpperCase(),
  );
  return (
    <>
      <T size={32} bold>
        Ledger
      </T>
      <View style={s.card}>
        <Label color={green}>On-device insights</Label>
        <View style={s.between}>
          {[
            [rupees(a.dailyEssentialBurn), "Essentials / day"],
            [
              actual === null ? "—" : (actual * 100).toFixed(1) + "%",
              "Save ratio",
            ],
          ].map(([v, l]) => (
            <View key={l}>
              <T size={24} bold>
                {v}
              </T>
              <Hint>{l}</Hint>
            </View>
          ))}
        </View>
        <Hint>
          {actual === null
            ? "Add income to measure your save ratio."
            : "Save ratio tracks net vault growth against income, excluding opening balances and manual top-ups."}
        </Hint>
        <Hint>Model target · {(w.base_save_ratio * 100).toFixed(1)}%</Hint>
        <Hint>
          30-day average · {w.safety_buffer_multiplier.toFixed(2)}× safety
          margin · {w.samples_learned} adjustments
        </Hint>
        <View style={s.rule} />
        <Label>Recurring bills</Label>
        {a.recurringBills.map((b) => (
          <View key={b.merchant} style={s.between}>
            <T style={{ flex: 1 }}>{b.merchant}</T>
            <Hint>
              {new Date(b.due).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
              })}
            </Hint>
            <T bold>{rupees(b.amount)}</T>
          </View>
        ))}
        {!a.recurringBills.length && (
          <Hint>
            No recurring bills detected yet. Log bills or expenses to train your
            local model.
          </Hint>
        )}
      </View>
      <Button
        title="Import SMS / Statement"
        onPress={() => {
          m.setError("");
          setImporting(true);
        }}
      />
      {importing && (
        <ImportLedger
          m={m}
          close={() => {
            setImporting(false);
            select("All");
            more(30);
          }}
        />
      )}
      <Choices
        options={["All", "Credit", "Debit"]}
        value={filter}
        select={(x) => {
          select(x);
          more(30);
        }}
      />
      <View>
        {tx.slice(0, limit).map((t) => (
          <Row c={m.data.config} t={t} key={t.id} />
        ))}
        {!tx.length && (
          <Hint>
            {rows.length
              ? "No matching entries."
              : "Your ledger is empty. Start with a credit or expense on Home."}
          </Hint>
        )}
      </View>
      {tx.length > limit && (
        <Button title="Show more" onPress={() => more(limit + 30)} />
      )}
    </>
  );
}
