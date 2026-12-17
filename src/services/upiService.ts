import { validAmount, validUpi, rupees } from "../types";
import { parseMerchantQr } from "./merchantQr";

export const apps = [
  {
    name: "Google Pay",
    scheme: "tez://upi/pay",
    home: "gpay",
    pkg: "com.google.android.apps.nbu.paisa.user",
  },
  {
    name: "PhonePe",
    scheme: "phonepe://pay",
    home: "phonepe",
    pkg: "com.phonepe.app",
  },
  {
    name: "Paytm",
    scheme: "paytmmp://upi/pay",
    home: "paytmmp",
    pkg: "net.one97.paytm",
  },
  { name: "BHIM", scheme: "", home: "bhim", pkg: "in.org.npci.upiapp" },
  {
    name: "CRED",
    scheme: "",
    home: "credpay",
    pkg: "com.dreamplug.androidapp",
  },
  {
    name: "Amazon Pay",
    scheme: "",
    home: "amazonpay",
    pkg: "in.amazon.mShop.android.shopping",
  },
] as const;
export type NamedApp = (typeof apps)[number]["name"];
export type AppName = NamedApp | "Any UPI App" | "Manual";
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

export function isMerchantQr(p: Payment) {
  return (
    p.flowType === "VAULT_SPEND" && !!p.rawQr && !!parseMerchantQr(p.rawQr).mc
  );
}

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
      "&cu=INR"
    );
  const qr = parseMerchantQr(p.rawQr);
  if (qr.payee !== p.payeeUpiId || p.flowType !== "VAULT_SPEND")
    throw Error("QR destination changed.");
  // Preserve order, escaping and signatures. Re-serializing can invalidate a signed QR.
  const query = p.rawQr.slice(10);
  if (Number(qr.amount) === p.amount) return query;
  const amount = p.amount.toFixed(2);
  if (!qr.amount)
    return query + (query.endsWith("&") ? "" : "&") + "am=" + amount;
  return query.replace(
    /(^|&)(am=)[^&]*/i,
    (_, start, key) => start + key + amount,
  );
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
// A personal handoff only identifies the app. Never send recipient or payment fields.
export function appHomeUri(name: NamedApp, androidWeb = false) {
  const app = apps.find((a) => a.name === name)!;
  if (!androidWeb) return app.home + "://";
  const scheme = app.name === "Google Pay" ? "tez" : app.home;
  return "intent://#Intent;scheme=" + scheme + ";package=" + app.pkg + ";end";
}
export async function openAppHome(name: NamedApp) {
  const { Platform, NativeModules } =
    require("react-native") as typeof import("react-native");
  const app = apps.find((a) => a.name === name)!;
  if (Platform.OS === "android" && NativeModules.UpiLauncher?.openHome) {
    await NativeModules.UpiLauncher.openHome(app.pkg);
  } else if (Platform.OS === "web") {
    const android = /Android/i.test(navigator.userAgent);
    if (!android && !/iPhone|iPad|iPod/i.test(navigator.userAgent))
      throw Error("Open the app on your phone.");
    window.location.assign(appHomeUri(name, android));
  } else {
    const Linking = require("expo-linking") as typeof import("expo-linking");
    await Linking.openURL(
      Platform.OS === "android" && name === "Google Pay"
        ? "tez://"
        : appHomeUri(name),
    );
  }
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
export async function copyAndOpenHint(p: Payment, app?: NamedApp) {
  await copyText(p.payeeUpiId);
  if (app)
    return (
      "UPI ID copied · Paste inside " + app + " to pay " + rupees(p.amount)
    );
  return (
    "Copied · Pay " +
    rupees(p.amount) +
    " to " +
    p.payeeUpiId +
    " inside your UPI app."
  );
}
