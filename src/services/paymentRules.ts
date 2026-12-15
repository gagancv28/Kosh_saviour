import { validAmount, validUpi } from "../types";
export const cooldownMs = 90_000;
export const secondsLeft = (deadline: number, now: number) =>
  deadline > 0 ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 90;
export function upiUrl(payee: string, amount: number, kind = "LOCK") {
  if (!validUpi(payee) || !validAmount(amount))
    throw Error("Invalid amount or UPI ID");
  const name =
    kind === "LOCK" ? "Kosh Vault" : kind === "DRIP" ? "Kosh Spend" : payee;
  const note =
    kind === "LOCK"
      ? "Kosh Smart Lock"
      : kind === "DRIP"
        ? "Kosh Drip"
        : "Kosh Payment";
  return (
    "upi://pay?pa=" +
    encodeURIComponent(payee) +
    "&pn=" +
    encodeURIComponent(name) +
    "&am=" +
    amount.toFixed(2) +
    "&cu=INR&tn=" +
    encodeURIComponent(note)
  );
}
