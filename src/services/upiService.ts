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
export function appHomeUri(
  name: NamedApp,
  androidWeb = false,
  fallbackUrl?: string,
) {
  const app = apps.find((a) => a.name === name)!;
  if (!androidWeb) return app.home + "://";
  const scheme = app.name === "Google Pay" ? "tez" : app.home;
  if (!fallbackUrl) return scheme + "://";
  return (
    "intent://#Intent;scheme=" +
    scheme +
    ";package=" +
    app.pkg +
    ";S.browser_fallback_url=" +
    encodeURIComponent(fallbackUrl) +
    ";end"
  );
}
export function webHomeLink(name: NamedApp) {
  return appHomeUri(
    name,
    /Android/i.test(navigator.userAgent),
    window.location.href,
  );
}

export function copyWebNow(value: string) {
  const field = document.createElement("textarea");
  const previous = document.activeElement as HTMLElement | null;
  field.value = value;
  field.readOnly = true;
  field.style.cssText =
    "position:fixed;left:-9999px;top:0;font-size:16px;opacity:0";
  document.body.appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previous?.focus?.({ preventScroll: true });
  }
}

// A fallback redirect can reload this tab before the asynchronous SQLite commit.
// Keep the full request only until that commit completes.
type WebCopy = {
  id: string;
  app: NamedApp;
  copied: boolean;
  payment?: PendingPayment;
};
const copyKey = (demo: boolean) =>
  demo ? "kosh:copy:demo" : "kosh:copy:personal";
export function readWebCopy(demo: boolean): WebCopy | null {
  try {
    return JSON.parse(sessionStorage.getItem(copyKey(demo)) || "null");
  } catch {
    return null;
  }
}
export function clearWebCopy(demo: boolean) {
  try {
    sessionStorage.removeItem(copyKey(demo));
  } catch {}
}
export function commitWebCopy(demo: boolean, record: WebCopy) {
  const { id, app, copied } = record;
  try {
    sessionStorage.setItem(copyKey(demo), JSON.stringify({ id, app, copied }));
  } catch {
    clearWebCopy(demo);
  }
}
export function copyBannerText(p: Payment, copied: boolean) {
  return (
    (copied ? "UPI ID copied: " : "Copy manually: ") +
    p.payeeUpiId +
    " · Pay " +
    rupees(p.amount)
  );
}
export function startWebCopy(
  payment: PendingPayment,
  app: NamedApp,
  demo: boolean,
) {
  const copied = copyWebNow(payment.payeeUpiId);
  const record: WebCopy = { id: payment.id, app, copied, payment };
  try {
    sessionStorage.setItem(copyKey(demo), JSON.stringify(record));
  } catch {
    // Without a synchronous backup, save to SQLite before offering the retry link.
    return record;
  }
  // Stay in the original click stack. Never defer navigation to a promise or timer.
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    try {
      window.location.href = webHomeLink(app);
    } catch {
      /* The confirmation card has a native anchor retry. */
    }
  }
  return record;
}
export async function openAppHome(name: NamedApp) {
  const { Platform } = require("react-native") as typeof import("react-native");
  const app = apps.find((a) => a.name === name)!;
  const launcher =
    Platform.OS === "android"
      ? require("../../modules/kosh-tracker").native
      : null;
  if (launcher) {
    await launcher.openHome(app.pkg);
  } else if (Platform.OS === "web") {
    window.location.href = webHomeLink(name);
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
  const { Platform } = require("react-native") as typeof import("react-native");
  const app = apps.find((a) => a.name === p.selectedApp);
  const web = Platform.OS === "web";
  const androidWeb = web && /Android/i.test(navigator.userAgent);
  const uri = appUri(p, p.selectedApp, androidWeb);
  if (app && !app.scheme && !androidWeb) {
    const launcher =
      Platform.OS === "android"
        ? require("../../modules/kosh-tracker").native
        : null;
    if (launcher) return launcher.open(uri, app.pkg);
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
  if (app) return copyBannerText(p, true);
  return (
    "Copied · Pay " +
    rupees(p.amount) +
    " to " +
    p.payeeUpiId +
    " inside your UPI app."
  );
}
