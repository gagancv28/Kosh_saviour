import * as Linking from "expo-linking";
import { Alert } from "react-native";
import { rupees } from "../types";
import { upiUrl } from "./paymentRules";
export type Outcome = "opened" | "sandbox" | "cancel";
export async function triggerVaultTransfer(
  bankBUpiId: string,
  amount: number,
  demo = false,
  kind = "LOCK",
): Promise<Outcome> {
  const uri = upiUrl(bankBUpiId, amount, kind);
  if (!demo)
    try {
      await Linking.openURL(uri);
      return "opened";
    } catch {}
  return new Promise((resolve) =>
    Alert.alert(
      "Confirm Sandbox UPI Transfer",
      (demo
        ? "Demo ledger."
        : "Could not open a UPI app. Preview only. Personal balances will stay unchanged.") +
        "\n" +
        rupees(amount) +
        " → " +
        bankBUpiId +
        "\nNo money will move.",
      [
        { text: "Cancel", onPress: () => resolve("cancel") },
        { text: "Simulate", onPress: () => resolve("sandbox") },
      ],
      { cancelable: false },
    ),
  );
}
