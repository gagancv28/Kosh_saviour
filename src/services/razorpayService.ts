import { validUpi, validAmount } from "../types";
import { categories } from "./merchantQr";
export type VaultPayment = {
  amountInRupees: number;
  merchantName: string;
  merchantUpiId: string;
  category: (typeof categories)[number];
  bankBLabel: string;
};
export const checkoutScript = "https://checkout.razorpay.com/v1/checkout.js";
export const validKey = (id: string) =>
  /^rzp_test_[a-zA-Z0-9]{10,32}$/.test(id);
export const validPaymentId = (id: string) =>
  /^pay_[a-zA-Z0-9]{6,64}$/.test(id);
function checkoutKey() {
  return process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID?.trim() || "";
}
export const canCheckout = (online: boolean, amount: number) =>
  online && amount >= 1 && validKey(checkoutKey());
export function checkoutOptions(p: VaultPayment, orderId?: string) {
  if (
    !validKey(checkoutKey()) ||
    !validUpi(p.merchantUpiId) ||
    !validAmount(p.amountInRupees)
  )
    throw Error("Invalid test checkout details.");
  return {
    key: checkoutKey(),
    amount: Math.round(p.amountInRupees * 100),
    currency: "INR",
    name: "Kosh Vault UPI",
    description:
      "Vault Payout (" +
      p.bankBLabel +
      ") → " +
      (p.merchantName || p.merchantUpiId),
    prefill: {
      method: "upi",
    },
    theme: { color: "#0F766E" },
    retry: { enabled: false },
    ...(orderId ? { order_id: orderId } : {}),
  };
}
export type Options = ReturnType<typeof checkoutOptions>;
export type Result = {
  razorpay_payment_id: string;
  razorpay_signature?: string;
  razorpay_order_id?: string;
};
export type Host = (options: Options) => Promise<Result | null>;
const endpoint =
  process.env.EXPO_PUBLIC_RAZORPAY_SERVER?.replace(/\/$/, "") ||
  (typeof document !== "undefined"
    ? "/api/razorpay"
    : "http://127.0.0.1:4174/api/razorpay");
async function post(path: string, body: object) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw Error("Test checkout server unavailable.");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
export async function openRazorpayCheckout(p: VaultPayment, host: Host) {
  const options = checkoutOptions(p);
  const order = await post("/order", {
    keyId: options.key,
    amount: options.amount,
  });
  if (!/^order_[a-zA-Z0-9]+$/.test(order.id) || order.amount !== options.amount)
    throw Error("Invalid order.");
  options.order_id = order.id;
  const result = await host(options);
  if (!result) return null;
  if (!validPaymentId(result.razorpay_payment_id))
    throw Error("Missing payment reference.");
  if (
    !options.order_id ||
    result.razorpay_order_id !== options.order_id ||
    !result.razorpay_signature
  )
    throw Error("Invalid response.");
  const verified = await post("/verify", {
    ...result,
    amount: options.amount,
    proof: order.proof,
  });
  if (verified.ok !== true) throw Error("Signature verification failed.");
  return { id: result.razorpay_payment_id, verified: true as const };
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
      script.onload = () => {
        clearTimeout(timer);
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
