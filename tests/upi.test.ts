import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentQuery, appUri, Payment } from "../src/services/upiService";
const query =
  "pa=clinic%40bank&pn=Town+Clinic&mc=5912&am=48.0&tr=T1&tn=Visit%201&mode=02&orgid=42&sign=ab%2Bcd%3D&cu=INR";
const p: Payment = {
  id: "one",
  flowType: "VAULT_SPEND",
  amount: 48,
  payeeUpiId: "clinic@bank",
  payeeName: "Town Clinic",
  category: "Medical / Pharmacy",
  createdAt: 1,
  rawQr: "upi://pay?" + query,
};
test("signed payment queries retain exact encoding, order and optional fields", () => {
  assert.equal(paymentQuery(p), query);
  assert.equal(
    paymentQuery({ ...p, amount: 48.5 }),
    query.replace("am=48.0", "am=48.50"),
  );
  assert.equal(
    paymentQuery({ ...p, rawQr: "upi://pay?pa=clinic@bank" }),
    "pa=clinic@bank&am=48.00&cu=INR",
  );
  assert.throws(() => paymentQuery({ ...p, payeeUpiId: "different@bank" }));
  for (const suffix of ["&pa=another@bank", "&AM=999", "#Intent;end", "&am"])
    assert.throws(() => paymentQuery({ ...p, rawQr: p.rawQr + suffix }));
});
test("app schemes and Android package intents preserve the payment query", () => {
  assert.equal(appUri(p, "Google Pay"), "tez://upi/pay?" + query);
  assert.equal(appUri(p, "PhonePe"), "phonepe://pay?" + query);
  assert.equal(appUri(p, "Paytm"), "paytmmp://upi/pay?" + query);
  assert.equal(appUri(p, "Any UPI App", true), "upi://pay?" + query);
  for (const [name, pkg] of [
    ["BHIM", "in.org.npci.upiapp"],
    ["CRED", "com.dreamplug.androidapp"],
    ["Amazon Pay", "in.amazon.mShop.android.shopping"],
  ] as const) {
    assert.equal(
      appUri(p, name, true),
      "intent://pay?" + query + "#Intent;scheme=upi;package=" + pkg + ";end",
    );
  }
});
