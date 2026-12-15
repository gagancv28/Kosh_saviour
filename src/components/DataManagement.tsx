import React, { useState } from "react";
import { View } from "react-native";
import type { Treasury } from "../useTreasury";
import { T, Label, Hint, Button, s, amber, green } from "./ui";
export function DataManagement({ m }: { m: Treasury }) {
  const [confirm, ask] = useState(false),
    [exported, mark] = useState(false);
  return (
    <View style={s.card}>
      <Label>Data Management</Label>
      <Hint>
        {m.demo
          ? "You are using separate sample accounts. Your own ledger is unchanged."
          : "Sample accounts open separately. You can return to your own ledger here."}
      </Hint>
      <Button
        disabled={m.busy}
        title={m.demo ? "Return to my accounts" : "Load Sample Demo Data"}
        onPress={m.switchMode}
      />
      <Hint>
        Exports this ledger, including merchant details and transfer addresses.
        Keep the file private.
      </Hint>
      <Button
        disabled={m.busy}
        title="Export My Ledger (JSON)"
        onPress={async () => mark(await m.exportData())}
      />
      {exported && <T color={green}>Export prepared.</T>}
      {confirm ? (
        <View style={[s.card, { borderColor: amber }]}>
          <T bold color={amber}>
            Delete all Kosh data on this device?
          </T>
          <Hint>
            This permanently removes both ledgers, settings, pending transfers,
            learned weights and app lock. It cannot undo bank transfers or erase
            exported files.
          </Hint>
          <Button disabled={m.busy} title="Cancel" onPress={() => ask(false)} />
          <Button
            disabled={m.busy}
            primary
            color={amber}
            title="Delete both ledgers and reset"
            onPress={m.resetAll}
          />
        </View>
      ) : (
        <Button
          disabled={m.busy}
          color={amber}
          active
          title="Reset All App Data"
          onPress={() => ask(true)}
        />
      )}
    </View>
  );
}
