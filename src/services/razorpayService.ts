import { validUpi, validAmount } from "../types";
import { categories } from "./merchantQr";
export type VaultPayment = {
  amountInRupees: number;
  merchantName: string;
  merchantUpiId: string;
  category: (typeof categories)[number];
};
export const checkoutScript = "https://checkout.razorpay.com/v1/checkout.js";
export const validKey = (id: string) =>
  /^rzp_test_[a-zA-Z0-9]{10,32}$/.test(id);
export const validPaymentId = (id: unknown): id is string =>
  typeof id === "string" && id.trim().length > 0;
function checkoutKey() {
  return process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID?.trim() || "";
}
export const canCheckout = (online: boolean, amount: number) =>
  online && amount >= 1 && validKey(checkoutKey());
export type VaultTransfer = {
  amountInRupees: number;
  bankALabel: string;
  bankBLabel: string;
  bankBUpiId: string;
};
type Payment = VaultPayment | VaultTransfer;
export function checkoutOptions(p: Payment) {
  const key = checkoutKey();
  const transfer = "bankBUpiId" in p;
  const amount = Number(p.amountInRupees);
  if (
    !validKey(key) ||
    !validUpi(transfer ? p.bankBUpiId : p.merchantUpiId) ||
    !validAmount(amount)
  )
    throw Error("Invalid test checkout details.");
  return {
    key,
    amount: Math.round(amount * 100),
    currency: "INR",
    name: transfer ? "Kosh Vault Transfer" : "Kosh Vault UPI",
    description: transfer
      ? "Move from " +
        p.bankALabel +
        " to " +
        p.bankBLabel +
        " (" +
        p.bankBUpiId +
        ")"
      : "Vault Payout to " + (p.merchantName || p.merchantUpiId),
    prefill: {
      name: "Kosh User",
      email: "user@kosh.app",
      contact: "9999999999",
    },
    theme: { color: "#0F766E" },
    retry: { enabled: false },
  };
}
export type Options = ReturnType<typeof checkoutOptions>;
export type Result = { razorpay_payment_id: string };
export type Host = (options: Options) => Promise<Result | null>;
// Test-only callback for the local ledger. This is not bank settlement proof.
export async function openRazorpayCheckout(p: Payment, host: Host) {
  const result = await host(checkoutOptions(p));
  if (!result) return null;
  if (!validPaymentId(result.razorpay_payment_id))
    throw Error("Missing test payment reference.");
  return { id: result.razorpay_payment_id.trim() };
}
let loading: Promise<void> | undefined;
type Instance = {
  open: () => void;
  on: (name: string, fn: () => void) => void;
  close: () => void;
};
type CheckoutWindow = Window & { Razorpay?: new (options: object) => Instance };
export const launchWeb: Host = async (options) => {
  const w = window as CheckoutWindow;
  if (!w.Razorpay) {
    loading ??= new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(() => {
        script.remove();
        reject(Error("Checkout timed out"));
      }, 15000);
      script.src = checkoutScript;
      script.async = true;
      script.onload = () => {
        clearTimeout(timer);
        if (!w.Razorpay) {
          script.remove();
          reject(Error("Checkout unavailable"));
          return;
        }
        resolve();
      };
      script.onerror = () => {
        clearTimeout(timer);
        script.remove();
        reject(Error("Checkout unavailable"));
      };
      document.head.appendChild(script);
    }).finally(() => {
      loading = undefined;
    });
    await loading;
  }
  const Checkout = w.Razorpay;
  if (!Checkout) throw Error("Checkout unavailable");
  return new Promise((resolve, reject) => {
    const r = new Checkout({
      ...options,
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    });
    r.on("payment.failed", () => {
      reject(Error("Payment failed"));
      r.close();
    });
    r.open();
  });
};
export function checkoutHtml(options: Options) {
  const safe = JSON.stringify(options).replace(/</g, "\\u003c");
  return `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="background:#F7F6F2;color:#111111"><script>function send(value){window.ReactNativeWebView.postMessage(JSON.stringify(value))}</script><script src="${checkoutScript}" onerror="send('error')"></script><script>
 try {const r=new Razorpay({...${safe},handler:send,modal:{ondismiss:()=>send(null)}});r.on('payment.failed',()=>send('error'));r.open()}catch(e){send('error')}
 </script></body>`;
}
