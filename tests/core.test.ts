import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { upiUrl, cooldownMs, secondsLeft } from "../src/services/paymentRules";
test("vault UPI encodes the destination and rejects injected parameters", () => {
  assert.equal(
    upiUrl("self@bank", 42.5),
    "upi://pay?pa=self%40bank&pn=Kosh%20Vault&am=42.50&cu=INR&tn=Kosh%20Smart%20Lock",
  );
  assert.throws(() => upiUrl("self@bank&am=900", 25));
  assert.throws(() => upiUrl("self@bank", 0));
});
test("cooldown stays closed through the last millisecond", () => {
  const deadline = 100 + cooldownMs;
  assert.equal(secondsLeft(0, 999999), 90);
  assert.equal(secondsLeft(deadline, 100), 90);
  assert.equal(secondsLeft(deadline, 90099), 1);
  assert.equal(secondsLeft(deadline, 90100), 0);
});
import type { SQLiteDatabase } from "expo-sqlite";
import * as store from "../src/db/database";
import { nextRelease, Tx, validUpi } from "../src/types";
import { parseBankSms } from "../src/services/smsParser";
import {
  trainFromUserFeedback,
  predictSavingsSplit,
  analyzeExpenditure,
} from "../src/ml/adaptiveSplitter";
function sqlite() {
  const sql = new DatabaseSync(":memory:");
  return {
    execAsync: async (s: string) => sql.exec(s),
    runAsync: async (s: string, ...args: string[]) =>
      sql.prepare(s).run(...args),
    getFirstAsync: async (s: string, ...args: string[]) =>
      sql.prepare(s).get(...args),
    getAllAsync: async (s: string, ...args: string[]) =>
      sql.prepare(s).all(...args),
    withTransactionAsync: async (fn: () => Promise<void>) => {
      sql.exec("BEGIN");
      try {
        await fn();
        sql.exec("COMMIT");
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as SQLiteDatabase;
}
test("Indian alerts, grouped amounts, merchant and failures", () => {
  const t = parseBankSms("HDFC Bank: Rs. 8,500.00 credited to A/c XX412");
  assert.equal(t?.account, "412");
  assert.equal(t?.amount, 8500);
  assert.equal(t?.bank, "HDFC");
  assert.equal(parseBankSms("INR 240 debited at ZOMATO")?.merchant, "ZOMATO");
  assert.equal(
    parseBankSms("SBI A/c XX4567 credited by ₹1,23,400.50")?.amount,
    123400.5,
  );
  for (const text of [
    "INR 300 debited failed",
    "OTP INR 300 paid",
    "Avl bal INR 800",
    "Rs 1.222 credited",
    "INR 0 credited",
  ])
    assert.equal(parseBankSms(text), null);
  assert.ok(!validUpi("test@upi&am=1"));
});
const weights = {
  base_save_ratio: 0.55,
  safety_buffer_multiplier: 1.15,
  burn_sensitivity: 1,
  samples_learned: 0,
};
test("rolling essentials exclude fixed costs and old rows", () => {
  const tx = (
    merchant: string,
    amount: number,
    month: number,
    date: number,
  ): Tx => ({
    id: merchant + month,
    merchant,
    amount,
    type: "DEBIT",
    timestamp: +new Date(2026, month, date),
    category: "ESSENTIAL",
    is_recurring: 0,
    account: "A",
    source: "manual",
  });
  const rows = [
    tx("Rent", 5000, 9, 22),
    tx("Rent", 5000, 10, 22),
    tx("Mess", 3000, 11, 5),
    tx("Old", 300, 8, 2),
  ];
  const now = +new Date(2026, 11, 15);
  const a = analyzeExpenditure(rows, now);
  assert.equal(a.dailyEssentialBurn, 100);
  assert.equal(a.remainingDays, 17);
  assert.equal(a.upcomingBills, 5000);
  assert.equal(predictSavingsSplit(2500, rows, weights, now).lockInBankB, 0);
  const p = predictSavingsSplit(12000, rows, weights, now);
  assert.equal(p.lockInBankB, 4295);
  assert.equal(p.keepInBankA, 7705);
});
test("online gradient direction, no-op and bounds", () => {
  let w = weights;
  assert.equal(trainFromUserFeedback(100, 20, 20, w), w);
  for (let i = 0; i < 100; i++) w = trainFromUserFeedback(100, 0, 100, w);
  assert.equal(w.base_save_ratio, 0.85);
  assert.equal(w.safety_buffer_multiplier, 1);
  for (let i = 0; i < 100; i++) w = trainFromUserFeedback(100, 100, 0, w);
  assert.equal(w.base_save_ratio, 0.15);
  assert.equal(w.safety_buffer_multiplier, 2);
});
test("offline feedback survives reconnect, retry and exactly one posting", async () => {
  const d = await store.initialize(sqlite(), true);
  const start = await store.read(d);
  await store.initialize(d, true);
  assert.equal((await store.read(d)).rows.length, start.rows.length);
  for (let i = 0; i < 2; i++)
    await store.ingest(d, "INR 12000 credited from Client", false, "one");
  assert.equal((await store.read(d)).queue[0].status, "QUEUED_OFFLINE");
  await store.prepare(d, "one", 900, undefined, false);
  await store.sync(d, true);
  const state = await store.read(d);
  assert.equal(state.queue.length, 1);
  assert.equal(state.queue[0].status, "AWAITING_UPI");
  await store.prepare(d, "one", 900);
  await assert.rejects(store.prepare(d, "one", 900));
  await store.resolveItem(d, "one", false, true);
  await store.prepare(d, "one", 900);
  await store.resolveItem(d, "one", true);
  await assert.rejects(store.resolveItem(d, "one", true));
  const end = await store.read(d);
  assert.equal(end.weights.samples_learned, 1);
  assert.equal(end.balance.B, start.balance.B + 900);
  assert.equal(end.balance.A, start.balance.A + 11100);
  assert.equal(end.queue.length, 0);
});
test("weekly boundary, drip deduplication and vault debit", async () => {
  const monday = +new Date(2026, 11, 14, 8);
  assert.equal(nextRelease("WEEKLY", monday - 1), monday);
  assert.equal(nextRelease("WEEKLY", monday), +new Date(2026, 11, 21, 8));
  const d = await store.initialize(sqlite(), true);
  const initial = await store.read(d);
  await store.sync(d, true, initial.config.next_drip);
  await store.sync(d, true, initial.config.next_drip + 86400000);
  const { queue } = await store.read(d);
  assert.equal(queue.length, 1);
  await store.prepare(d, queue[0].id, 250);
  await store.resolveItem(d, queue[0].id, true);
  await store.prepare(d, "pay", 150, {
    kind: "ESSENTIAL",
    payee: "clinic@upi",
  });
  await store.resolveItem(d, "pay", true);
  assert.equal((await store.read(d)).balance.B, initial.balance.B - 400);
});
test("personal setup is unseeded and account suffix gates alerts", async () => {
  const d = await store.initialize(sqlite(), false);
  const { config, rows } = await store.read(d);
  assert.equal(rows.length, 0);
  await store.saveConfig(
    d,
    {
      ...config,
      bankA_label: "Spending",
      bankB_label: "Savings",
      bankA_upi_id: "testa@upi",
      bankB_upi_id: "testb@upi",
      account_suffix: "1234",
      alerts_package: "com.bank",
    },
    400,
    300,
  );
  await store.ingest(d, "Rs 400 credited to A/c XX3210", false, "other", true);
  await store.ingest(d, "Rs 400 credited to A/c XX1234", false, "mine", true);
  assert.equal((await store.read(d)).balance.A, 800);
});
import { parseMerchantQr, samples, classify } from "../src/services/merchantQr";
import {
  checkoutOptions,
  openRazorpayCheckout,
  launchWeb,
  checkoutScript,
  canCheckout,
  checkoutHtml,
  VaultPayment,
  validKey,
} from "../src/services/razorpayService";
import { createHmac } from "node:crypto";
const { createGateway } = require("../preview/razorpay.cjs");
const testId = [
  "rzp",
  "test",
  require("node:crypto").randomBytes(8).toString("hex"),
].join("_");
process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID = testId;
const payment: VaultPayment = {
  amountInRupees: 480.15,
  merchantName: "Apollo Pharmacy",
  merchantUpiId: "apollo.meds@icici",
  category: "Medical / Pharmacy",
};
test("sample QRs fill decoded names, amounts and gates", () => {
  assert.deepEqual(parseMerchantQr(samples[0][1]), {
    payee: "apollo.meds@icici",
    name: "Apollo Pharmacy",
    amount: "480",
    index: 0,
  });
  assert.deepEqual(parseMerchantQr(samples[1][1]), {
    payee: "swiggy@axisbank",
    name: "Swiggy Late Night",
    amount: "340",
    index: 3,
  });
  assert.equal(parseMerchantQr("upi://pay?pa=unlisted@bank&mc=5541").index, 1);
  assert.equal(
    parseMerchantQr("upi://pay?pa=unlisted@bank&pn=City%20University").index,
    2,
  );
  assert.equal(classify("test@ybl", "Apollo"), 5);
  assert.equal(classify("flipkart@axis", "", "5912"), 4);
  for (const s of [
    "https://pay?pa=swiggy@axis",
    "upi://pay?pa=bad",
    "upi://pay?pa=someone@bank&am=1.001",
    "upi://pay?pa=test@upi&PA=other@upi",
    "upi://pay?pa=test@upi&cu=USD",
    "upi://pay?pa=test@upi&pn=%ZZ",
  ])
    assert.throws(() => parseMerchantQr(s));
});
test("test-only checkout, paise conversion and safe HTML", () => {
  assert.equal(checkoutOptions(payment).amount, 48015);
  assert.equal(
    checkoutOptions(payment).description,
    "Vault Payout to Apollo Pharmacy",
  );
  assert.equal(validKey(testId.replace("test", "live")), false);
  assert.equal(canCheckout(false, 480), false);
  assert.equal(canCheckout(true, 480), true);
  assert.equal(checkoutOptions(payment).key, testId);
  delete process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID;
  try {
    assert.equal(canCheckout(true, 480), false);
    assert.throws(() => checkoutOptions(payment));
  } finally {
    process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID = testId;
  }
  assert.ok(
    !checkoutHtml(
      checkoutOptions({
        ...payment,
        merchantName: "</script><script>alert(1)",
      }),
    ).includes("</script><script>alert(1)"),
  );
});
test("server verifies signatures against the original amount and order exactly once", async () => {
  const secret = "fixture-only";
  const gw = createGateway(testId, secret, async () => ({
    ok: true,
    json: async () => ({ id: "order_123", amount: 48015, currency: "INR" }),
  }));
  const order = await gw("/order", { keyId: testId, amount: 48015 });
  const result = {
    amount: 48015,
    razorpay_order_id: order.id,
    razorpay_payment_id: "pay_123456",
    razorpay_signature: createHmac("sha256", secret)
      .update("order_123|pay_123456")
      .digest("hex"),
  };
  assert.equal((await gw("/verify", { ...result, amount: 1 })).ok, false);
  assert.equal(
    (await gw("/verify", { ...result, razorpay_signature: "0".repeat(64) })).ok,
    false,
  );
  assert.equal((await gw("/verify", result)).ok, true);
  assert.equal((await gw("/verify", result)).ok, false);
});
test("test payment IDs debit Bank B once and retain the receipt", async () => {
  const d = await store.initialize(sqlite(), true);
  const before = await store.read(d);
  const receipt = { id: "pay_1234567890" };
  await assert.rejects(store.debitVault(d, payment, { id: "  " }));
  await store.debitVault(d, payment, receipt);
  await assert.rejects(store.debitVault(d, payment, receipt));
  await store.initialize(d, true);
  const after = await store.read(d);
  assert.ok(!("razorpay_key_id" in after.config));
  assert.equal(after.balance.B, before.balance.B - 480.15);
  assert.equal(after.balance.A, before.balance.A);
  assert.equal(after.rows[0].merchant, payment.merchantName);
  assert.equal(after.rows[0].spend_category, payment.category);
  assert.equal(after.rows[0].razorpay_payment_id, receipt.id);
});

test("client checkout accepts an ID alone, rejects empty IDs and does not call a server", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error("Unexpected network call");
  };
  try {
    assert.equal(await openRazorpayCheckout(payment, async () => null), null);
    await assert.rejects(
      openRazorpayCheckout(payment, async () => ({ razorpay_payment_id: " " })),
    );
    const receipt = await openRazorpayCheckout(payment, async (options) => {
      assert.deepEqual(options.prefill, {
        name: "Kosh User",
        email: "user@kosh.app",
        contact: "9999999999",
      });
      assert.ok(!("order_id" in options));
      return { razorpay_payment_id: "abc" };
    });
    assert.deepEqual(receipt, { id: "abc" });
    const transfer = checkoutOptions({
      bankALabel: "Daily",
      bankBLabel: "Vault",
      bankBUpiId: "bank@upi",
      amountInRupees: 123.45,
    });
    assert.equal(transfer.amount, 12345);
    assert.equal(transfer.name, "Kosh Vault Transfer");
    assert.equal(transfer.description, "Move from Daily to Vault (bank@upi)");
  } finally {
    globalThis.fetch = original;
  }
});

test("browser waits for checkout.js and reuses its constructor", async () => {
  const windowStub: { Razorpay?: unknown } = {};
  let count = 0;
  const scripts: HTMLScriptElement[] = [];
  Object.assign(globalThis, {
    window: windowStub,
    document: {
      createElement: () => ({}),
      head: { appendChild: (s: HTMLScriptElement) => scripts.push(s) },
    },
  });
  try {
    const result = openRazorpayCheckout(payment, launchWeb);
    assert.equal(scripts[0].src, checkoutScript);
    windowStub.Razorpay = class {
      constructor(private options: { handler: (value: object) => void }) {
        count++;
      }
      on() {}
      open() {
        this.options.handler({ razorpay_payment_id: "pay_demo" });
      }
    };
    assert.equal(count, 0);
    scripts[0].onload!(new Event("load"));
    assert.deepEqual(await result, { id: "pay_demo" });
    await openRazorpayCheckout(payment, launchWeb);
    assert.equal(scripts.length, 1);
    assert.equal(count, 2);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  }
});

import { readPreferences, savePreference } from "../src/db/preferences";
test("fresh install starts at personal setup, skip persists and demo is populated", async () => {
  const prefs = sqlite();
  assert.deepEqual(await readPreferences(prefs), {
    locked: false,
    demo: false,
  });
  const personal = await store.initialize(sqlite(), false);
  const { config } = await store.read(personal);
  assert.equal(config.onboarding_complete, 0);
  await savePreference(prefs, "demo", true);
  const demo = await store.initialize(
    sqlite(),
    (await readPreferences(prefs)).demo,
  );
  assert.ok((await store.read(demo)).rows.length > 0);
  assert.equal((await store.read(personal)).config.onboarding_complete, 0);
});
test("existing profile survives lock migration and lock spans both ledgers", async () => {
  const prefs = sqlite();
  await prefs.execAsync(
    "CREATE TABLE settings(id INTEGER PRIMARY KEY,demo INTEGER); INSERT INTO settings VALUES(1,1)",
  );
  assert.deepEqual(await readPreferences(prefs), { demo: true, locked: false });
  await savePreference(prefs, "app_lock", true);
  assert.deepEqual(await readPreferences(prefs), { demo: true, locked: true });
  await savePreference(prefs, "demo", false);
  assert.deepEqual(await readPreferences(prefs), { demo: false, locked: true });
  await savePreference(prefs, "app_lock", false);
  assert.equal((await readPreferences(prefs)).locked, false);
});
test("setup starts paused until Rules enables a drip and never duplicates opening balances", async () => {
  const db = await store.initialize(sqlite(), false);
  const { config } = await store.read(db);
  const input = {
    ...config,
    bankA_label: "Spending",
    bankB_label: "Savings",
    bankA_upi_id: "spend@upi",
    bankB_upi_id: "vault@upi",
  };
  await assert.rejects(
    store.saveConfig(db, { ...input, bankB_upi_id: "SPEND@UPI" }, 0, 0),
  );
  assert.equal((await store.read(db)).config.onboarding_complete, 0);
  await db.withTransactionAsync(() => store.saveConfig(db, input, 2500, 9000));
  await store.initialize(db, false);
  const initial = await store.read(db);
  assert.equal(initial.config.drip_mode, "DAILY");
  assert.equal(initial.config.drip_amount, 0);
  await store.sync(db, true, initial.config.next_drip + 86400000);
  assert.equal((await store.read(db)).queue.length, 0);
  await store.saveConfig(
    db,
    { ...initial.config, drip_mode: "WEEKLY", drip_amount: 320 },
    2500,
    9000,
  );
  await store.initialize(db, false);
  const state = await store.read(db);
  assert.equal(state.config.onboarding_complete, 1);
  assert.equal(state.config.drip_mode, "WEEKLY");
  assert.equal(state.config.drip_amount, 320);
  assert.equal(state.config.bankB_upi_id, "vault@upi");
  assert.deepEqual(state.balance, { A: 2500, B: 9000 });
});
