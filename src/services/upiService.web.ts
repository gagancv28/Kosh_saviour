import { rupees } from "../types";
export async function triggerVaultTransfer(
  payee: string,
  amount: number,
  demo = false,
  _kind = "LOCK",
) {
  // Web drips use manual review. Vault locks are handled by Razorpay.
  if (!demo) return "opened";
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
