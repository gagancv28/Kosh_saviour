import { test } from "node:test";
import assert from "node:assert/strict";
import {
  paymentQuery,
  appUri,
  Payment,
  apps,
  appHomeUri,
  startWebCopy,
  readWebCopy,
  commitWebCopy,
  clearWebCopy,
  isMerchantQr,
} from "../src/services/upiService";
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
    "pa=clinic@bank&am=48.00",
  );
  assert.throws(() => paymentQuery({ ...p, payeeUpiId: "different@bank" }));
  for (const suffix of ["&pa=another@bank", "&AM=999", "#Intent;end", "&am"])
    assert.throws(() => paymentQuery({ ...p, rawQr: p.rawQr + suffix }));
});
test("only a non-empty merchant code selects the direct QR flow", () => {
  assert.equal(isMerchantQr(p), true);
  assert.equal(
    isMerchantQr({ ...p, rawQr: undefined, flowType: "VAULT_TRANSFER" }),
    false,
  );
  for (const suffix of ["", "&mc=", "&mc=%20+", "&tn=mc%3D5912"]) {
    assert.equal(
      isMerchantQr({ ...p, rawQr: "upi://pay?pa=clinic@bank" + suffix }),
      false,
    );
  }
  assert.equal(
    isMerchantQr({ ...p, rawQr: "upi://pay?pa=clinic@bank&MC=0000" }),
    true,
  );
});
test("amount edits leave scanned keys, optional currency and missing note untouched", () => {
  const original = "pa=clinic%40bank&AM=48.00&cu=inr&mc=5912&sign=Ab%2B%3D";
  const payment = { ...p, rawQr: "upi://pay?" + original };
  assert.equal(paymentQuery(payment), original);
  assert.equal(
    paymentQuery({ ...payment, amount: 12.55 }),
    original.replace("48.00", "12.55"),
  );
  assert.equal(appUri(payment, "PhonePe"), "phonepe://pay?" + original);
});
const currentUrl = "https://kosh.vercel.app/?from=upi&x=1#home";
test("personal app home links contain no payment data", () => {
  for (const app of apps) {
    assert.equal(appHomeUri(app.name), app.home + "://");
    const intent = appHomeUri(app.name, true, currentUrl);
    assert.ok(
      intent.endsWith(
        ";S.browser_fallback_url=" + encodeURIComponent(currentUrl) + ";end",
      ),
    );
    assert.doesNotMatch(intent, /category=|LAUNCHER/);
    assert.ok(intent.includes("package=" + app.pkg + ";"));
    assert.doesNotMatch(intent, /\?|\/pay|\bam=|\btn=|\bpa=/);
  }
  assert.equal(appHomeUri("PhonePe", true), "phonepe://");
  assert.equal(appHomeUri("Google Pay", true), "tez://");
  assert.equal(appHomeUri("Paytm", true), "paytmmp://");
});
test("Android copy and launch run synchronously with a recoverable pending request", () => {
  const events: string[] = [];
  const data = new Map<string, string>();
  let destination = "";
  const field = {
    value: "",
    style: {},
    focus() {},
    select() {},
    setSelectionRange() {},
    remove() {},
  };
  const mocks = {
    navigator: { userAgent: "Android Chrome" },
    document: {
      createElement: () => field,
      body: { appendChild() {} },
      execCommand(command: string) {
        events.push(command);
        return true;
      },
    },
    sessionStorage: {
      getItem: (key: string) => data.get(key),
      setItem(key: string, value: string) {
        events.push("save");
        data.set(key, value);
      },
      removeItem: (key: string) => data.delete(key),
    },
    window: {
      location: {
        get href() {
          return currentUrl;
        },
        set href(uri: string) {
          events.push("launch");
          destination = uri;
        },
      },
    },
  };
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  try {
    for (const [key, value] of Object.entries(mocks))
      Object.defineProperty(globalThis, key, { configurable: true, value });
    const record = startWebCopy(
      { ...p, rawQr: undefined, selectedApp: "PhonePe" },
      "PhonePe",
      false,
    );
    assert.deepEqual(events, ["copy", "save", "launch"]);
    assert.equal(field.value, p.payeeUpiId);
    assert.equal(destination, appHomeUri("PhonePe", true, currentUrl));
    assert.equal(readWebCopy(false)?.payment?.id, p.id);
    assert.equal(readWebCopy(true), null);
    commitWebCopy(false, record);
    assert.deepEqual(readWebCopy(false), {
      id: p.id,
      app: "PhonePe",
      copied: true,
    });
    clearWebCopy(false);
    assert.equal(readWebCopy(false), null);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (originals[key])
        Object.defineProperty(globalThis, key, originals[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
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
