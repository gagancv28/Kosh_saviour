import { validAmount, validUpi, rupees } from "../types";
import { parseMerchantQr } from "./merchantQr";

export const apps = [
  {
    name: "Google Pay",
    scheme: "tez://upi/pay",
    pkg: "com.google.android.apps.nbu.paisa.user",
  },
  { name: "PhonePe", scheme: "phonepe://pay", pkg: "com.phonepe.app" },
  { name: "Paytm", scheme: "paytmmp://upi/pay", pkg: "net.one97.paytm" },
  { name: "BHIM", scheme: "", pkg: "in.org.npci.upiapp" },
  { name: "CRED", scheme: "", pkg: "com.dreamplug.androidapp" },
  { name: "Amazon Pay", scheme: "", pkg: "in.amazon.mShop.android.shopping" },
] as const;
export type AppName = (typeof apps)[number]["name"] | "Any UPI App" | "Manual";
export type Payment = {
  id: string;
  flowType: "VAULT_TRANSFER" | "CREDIT_LOCK" | "VAULT_SPEND" | "DRIP";
  amount: number;
  payeeName: string;
  payeeUpiId: string;
  category: string;
  createdAt: number;
  rawQr?: string;
  queueId?: string;
  note?: string;
};
export type PendingPayment = Payment & { selectedApp: AppName };

export function paymentQuery(p: Payment) {
  if (!validUpi(p.payeeUpiId) || !validAmount(p.amount))
    throw Error("Check amount and UPI ID.");
  if (!p.rawQr)
    return (
      "pa=" +
      encodeURIComponent(p.payeeUpiId) +
      "&pn=" +
      encodeURIComponent(p.payeeName) +
      "&am=" +
      p.amount.toFixed(2) +
      "&cu=INR&tn=" +
      encodeURIComponent(
        p.flowType === "VAULT_SPEND"
          ? "Kosh Payment"
          : p.flowType === "DRIP"
            ? "Kosh Drip"
            : "Kosh Vault",
      )
    );
  const qr = parseMerchantQr(p.rawQr);
  if (qr.payee !== p.payeeUpiId || p.flowType !== "VAULT_SPEND")
    throw Error("QR destination changed.");
  // Preserve order, escaping and signatures. Re-serializing can invalidate a signed QR.
  let hasAmount = false,
    hasCurrency = false;
  const fields = p.rawQr
    .slice(10)
    .split("&")
    .map((pair) => {
      const key = decodeURIComponent(pair.split("=")[0]).trim().toLowerCase();
      if (key === "am") {
        hasAmount = true;
        if (Number(qr.amount) !== p.amount) return "am=" + p.amount.toFixed(2);
      }
      if (key === "cu") {
        hasCurrency = true;
        if (pair.slice(pair.indexOf("=") + 1) !== "INR") return "cu=INR";
      }
      return pair;
    });
  if (!hasAmount) fields.push("am=" + p.amount.toFixed(2));
  if (!hasCurrency) fields.push("cu=INR");
  return fields.join("&");
}
export function appUri(p: Payment, name: AppName, androidWeb = false) {
  const query = paymentQuery(p);
  if (name === "Any UPI App") return "upi://pay?" + query;
  const app = apps.find((a) => a.name === name);
  if (!app) throw Error("Choose a UPI app.");
  if (app.scheme) return app.scheme + "?" + query;
  if (androidWeb)
    return (
      "intent://pay?" + query + "#Intent;scheme=upi;package=" + app.pkg + ";end"
    );
  return "upi://pay?" + query;
}
export async function launchUpi(p: PendingPayment) {
  const { Platform, NativeModules } =
    require("react-native") as typeof import("react-native");
  const app = apps.find((a) => a.name === p.selectedApp);
  const web = Platform.OS === "web";
  const androidWeb = web && /Android/i.test(navigator.userAgent);
  const uri = appUri(p, p.selectedApp, androidWeb);
  if (app && !app.scheme && !androidWeb) {
    if (Platform.OS === "android" && NativeModules.UpiLauncher)
      return NativeModules.UpiLauncher.open(uri, app.pkg);
    throw Error(
      "Direct selection needs Android. Use the default picker or copy the UPI ID.",
    );
  }
  if (web) {
    if (!androidWeb && !/iPhone|iPad|iPod/i.test(navigator.userAgent))
      throw Error("Use your phone to pay. Copy the UPI ID and amount below.");
    window.location.assign(uri);
  } else {
    const Linking = require("expo-linking") as typeof import("expo-linking");
    await Linking.openURL(uri);
  }
}
export async function copyText(value: string) {
  try {
    const clipboard =
      require("expo-clipboard") as typeof import("expo-clipboard");
    if (await clipboard.setStringAsync(value)) return;
  } catch {}
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText)
    return navigator.clipboard.writeText(value);
  throw Error("Select the text above to copy it.");
}
export async function copyAndOpenHint(p: Payment) {
  await copyText(p.payeeUpiId);
  return (
    "Copied · Pay " +
    rupees(p.amount) +
    " to " +
    p.payeeUpiId +
    " inside your UPI app."
  );
}
