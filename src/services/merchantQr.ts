import { validUpi, amountOf, validAmount } from "../types";
export const categories = [
  "Medical / Pharmacy",
  "Fuel / Transit",
  "College / Utility",
  "Food Delivery",
  "Shopping / Entertainment",
  "P2P Transfer",
] as const;
export const samples = [
  [
    "Apollo Pharmacy · apollo.meds@icici · ₹480",
    "upi://pay?pa=apollo.meds%40icici&pn=Apollo%20Pharmacy&am=480&mc=5912&cu=INR",
  ],
  [
    "Swiggy Late Night · swiggy@axisbank · ₹340",
    "upi://pay?pa=swiggy@axisbank&pn=Swiggy+Late+Night&am=340&mc=5812&cu=INR",
  ],
] as const;
const codes = [
  ["5912", "8011", "8021", "8062", "8099"],
  ["5541", "5542", "4111", "4112", "4131"],
  ["4900", "8211", "8220", "8299"],
  ["5812", "5814"],
  ["5311", "5399", "5732", "7832", "7999"],
  ["4829", "6012"],
];
export function classify(vpa: string, name = "", mc = "") {
  const text = (vpa.split("@")[0] + " " + name).toLowerCase();
  if (/zomato|swiggy|blinkit|zepto/.test(text)) return 3;
  if (/bookmyshow|pvr|amazon|flipkart/.test(text)) return 4;
  const code = codes.findIndex((list) => list.includes(mc));
  if (code >= 3) return code;
  if (/@(okicici|oksbi|ybl)$/i.test(vpa)) return 5;
  if (code >= 0) return code;
  if (/pharmacy|medplus|apollo|hospital|clinic/.test(text)) return 0;
  if (/fuel|hpcl|iocl|metro|irctc/.test(text)) return 1;
  if (/college|university/.test(text)) return 2;
  return -1;
}
export function parseMerchantQr(raw: string) {
  if (raw.length > 4096 || !/^upi:\/\/pay\?/i.test(raw) || raw.includes("#"))
    throw Error("Scan a UPI payment QR.");
  const fields = new Map<string, string>();
  const decode = (s: string) =>
    decodeURIComponent(s.replace(/\+/g, " ")).trim();
  for (const pair of raw.slice(10).split("&")) {
    const i = pair.indexOf("=");
    if (!pair) continue;
    if (i < 1 || !/^[a-zA-Z0-9_.-]+$/.test(pair.slice(0, i)))
      throw Error("Malformed UPI field");
    const k = decode(pair.slice(0, i)).toLowerCase(),
      value = decode(pair.slice(i + 1));
    if (
      fields.has(k) ||
      /[\u0000-\u001f\u007f]/.test(pair) ||
      /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
    )
      throw Error("Ambiguous QR");
    fields.set(k, value);
  }
  const payee = fields.get("pa") || "",
    name = fields.get("pn") || "",
    amount = fields.get("am") || "";
  if (
    !validUpi(payee) ||
    name.length > 100 ||
    (fields.has("am") && !validAmount(amountOf(amount))) ||
    (fields.get("cu") || "INR").toUpperCase() !== "INR"
  )
    throw Error("Invalid merchant details");
  return {
    payee,
    name,
    amount,
    mc: fields.get("mc") || "",
    index: classify(payee, name, fields.get("mc")),
  };
}
