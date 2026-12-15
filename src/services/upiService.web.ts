import { upiUrl } from "./paymentRules";
import { rupees } from "../types";
export async function triggerVaultTransfer(
  payee: string,
  amount: number,
  demo = false,
  _kind = "LOCK",
) {
  if (!demo) {
    // Desktop users can make the transfer in their bank app and verify it on Home.
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      window.location.href = upiUrl(payee, amount, _kind);
    }
    return "opened";
  }
  return window.confirm(
    "Confirm Sandbox UPI Transfer\n" +
      rupees(amount) +
      " → " +
      payee +
      "\nNo money will move.",
  )
    ? "sandbox"
    : "cancel";
}
