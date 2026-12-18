import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import type { SQLiteDatabase } from "expo-sqlite";
import * as store from "../src/db/database";
import type { PendingPayment } from "../src/services/upiService";
import { readPreferences, savePreference } from "../src/db/preferences";
import { vaultFraction } from "../src/types";
import {
  predictSavingsSplit,
  realizedSaveRatio,
  analyzeExpenditure,
} from "../src/ml/adaptiveSplitter";
const SQL = require("sql.js/dist/sql-asm.js")();
const { openBrowserStore } = require("../src/db/browserStore");
const open = async (name: string): Promise<SQLiteDatabase> =>
  openBrowserStore(await SQL, name);
const ledger = async (name: string) =>
  store.initialize(await open(name), false);
const fixture = {
  bankA_label: "First",
  bankB_label: "Second",
  bankA_upi_id: "first@example",
  bankB_upi_id: "second@example",
  monthly_essentials: 3000,
  drip_amount: 250,
};
async function setup(db: SQLiteDatabase, a = 0, b = 0) {
  const { config } = await store.read(db);
  await db.withTransactionAsync(() =>
    store.saveConfig(db, { ...config, ...fixture }, a, b),
  );
}
test("Bank A sync posts only the difference, with no Vault movement or savings split", async () => {
  let db = await ledger("bank-a-sync");
  await setup(db, 500.03, 90.25);
  const original = await store.read(db);
  const sync = (
    tracked: number,
    actual: number,
    category: "ESSENTIAL" | "IMPULSE" = "IMPULSE",
  ) =>
    db.withTransactionAsync(() =>
      store.reconcileBankA(db, tracked, actual, category),
    );
  for (const invalid of [-1, NaN, Infinity, 0.001])
    await assert.rejects(sync(500.03, invalid));
  await sync(500.03, 500.03);
  assert.deepEqual(await store.read(db), original);
  await sync(500.03, 200.03, "ESSENTIAL");
  const essential = await store.read(db);
  assert.equal(essential.rows[0].category, "ESSENTIAL");
  assert.equal(essential.rows[0].amount, 300);
  assert.equal(essential.rows[0].merchant, "Balance Sync · First");
  assert.equal(essential.rows[0].type, "DEBIT");
  const older = {
    ...essential.rows[0],
    id: "previous",
    timestamp: essential.rows[0].timestamp - 28 * 86400000,
  };
  const analysis = analyzeExpenditure([...essential.rows, older]);
  assert.equal(analysis.dailyEssentialBurn, 20);
  assert.deepEqual(analysis.recurringBills, []);
  await assert.rejects(sync(500.03, 200.03), /Bank A changed/);
  await sync(200.03, 0);
  const zero = await store.read(db);
  assert.equal(zero.balance.A, 0);
  assert.equal(zero.rows[0].category, "IMPULSE");
  assert.equal(zero.rows[0].amount, 200.03);
  assert.equal(analyzeExpenditure(zero.rows).dailyEssentialBurn, 10);
  await sync(0, 83.29);
  await sync(83.29, 83.3);
  await db.closeAsync();
  db = await ledger("bank-a-sync");
  const saved = await store.read(db);
  assert.deepEqual(saved.balance, { A: 83.3, B: 90.25 });
  assert.equal(saved.rows[0].type, "CREDIT");
  assert.equal(saved.rows[0].amount, 0.01);
  assert.equal(saved.rows[0].account, "A");
  assert.equal(saved.rows.length, original.rows.length + 4);
  assert.deepEqual(saved.queue, original.queue);
  assert.deepEqual(saved.weights, original.weights);
  await db.closeAsync();
});
test("UPI handoffs persist, retry and post exactly once on confirmation", async () => {
  let db = await ledger("direct-upi");
  await setup(db, 1000, 200);
  const stage = (p: PendingPayment) =>
    db.withTransactionAsync(() => store.stagePayment(db, p));
  const finish = (id: string, paid: boolean, utr = "") =>
    db.withTransactionAsync(() => store.finishPayment(db, id, paid, utr));
  const transfer: PendingPayment = {
    id: "manual",
    flowType: "VAULT_TRANSFER",
    amount: 125.12,
    payeeUpiId: fixture.bankB_upi_id,
    payeeName: fixture.bankB_label,
    category: "VAULT_TRANSFER",
    selectedApp: "PhonePe",
    createdAt: Date.now(),
  };
  await assert.rejects(stage({ ...transfer, amount: 1001 }));
  await stage(transfer);
  await assert.rejects(stage({ ...transfer, id: "overlap" }));
  await db.closeAsync();
  db = await ledger("direct-upi");
  const restored = await store.read(db);
  assert.equal(restored.pending?.selectedApp, "PhonePe");
  assert.deepEqual(restored.balance, { A: 1000, B: 200 });
  await stage({ ...transfer, selectedApp: "Google Pay" });
  await assert.rejects(finish("manual", true, "123"));
  await finish("manual", true, "012345678901");
  await assert.rejects(finish("manual", true));
  const paid = await store.read(db);
  assert.equal(paid.pending, null);
  assert.deepEqual(paid.balance, { A: 874.88, B: 325.12 });
  assert.equal(paid.rows[0].utr, "012345678901");
  assert.equal(paid.rows[0].upi_app, "Google Pay");
  assert.equal(paid.config.last_upi_app, "Google Pay");
  assert.equal(paid.weights.samples_learned, 0);
  const spend: PendingPayment = {
    ...transfer,
    id: "spend",
    flowType: "VAULT_SPEND",
    amount: 50,
    payeeName: "Clinic",
    payeeUpiId: "clinic@bank",
    category: "Medical / Pharmacy",
    rawQr: "upi://pay?pa=clinic@bank&pn=Clinic&tr=A&sign=B",
  };
  await stage(spend);
  await finish("spend", false);
  assert.deepEqual((await store.read(db)).balance, paid.balance);
  await stage(spend);
  await assert.rejects(finish("spend", true, "012345678901"));
  assert.equal((await store.read(db)).pending?.rawQr, spend.rawQr);
  await finish("spend", true);
  const spent = await store.read(db);
  assert.deepEqual(spent.balance, { A: 874.88, B: 275.12 });
  assert.equal(spent.rows[0].merchant, "Clinic");
  assert.equal(spent.rows[0].category, "ESSENTIAL");
  assert.equal(spent.rows[0].spend_category, spend.category);
  assert.equal(spent.rows[0].upi_app, "PhonePe");
  await db.withTransactionAsync(async () => {
    await store.ingest(
      db,
      {
        type: "CREDIT",
        amount: 500,
        merchant: "Income",
        category: "ESSENTIAL",
      },
      true,
      "credit",
    );
  });
  const lock: PendingPayment = {
    ...transfer,
    id: "split",
    queueId: "credit",
    flowType: "CREDIT_LOCK",
  };
  await stage(lock);
  await finish("split", false);
  assert.equal((await store.read(db)).weights.samples_learned, 0);
  await stage(lock);
  await finish("split", true, "123456789012");
  await db.closeAsync();
  db = await ledger("direct-upi");
  const final = await store.read(db);
  assert.deepEqual(final.balance, { A: 1249.76, B: 400.24 });
  assert.equal(final.weights.samples_learned, 1);
  assert.equal(final.rows[0].utr, "123456789012");
  assert.equal(final.rows[0].category, "VAULT_TRANSFER");
  assert.equal(final.queue.length, 0);
  assert.equal(final.pending, null);
  await db.closeAsync();
});
test("manual funding requires confirmation, survives reload and never trains the model", async () => {
  let db = await ledger("self-transfer");
  await setup(db, 500, 10);
  const before = await store.read(db);
  const begin = (id: string, n: number, log = true) =>
    db.withTransactionAsync(() =>
      store.beginFunding(db, id, n, fixture.bankB_upi_id, "June", log),
    );
  const finish = (id: string, paid: boolean) =>
    db.withTransactionAsync(() => store.resolveItem(db, id, paid));
  for (const invalid of [0, -1, 500.01, NaN, 0.001])
    await assert.rejects(begin("invalid", invalid));
  await begin("cancel", 50);
  await finish("cancel", false);
  assert.deepEqual(await store.read(db), before);
  await begin("transfer", 100.15);
  await assert.rejects(begin("overlap", 5));
  await db.closeAsync();
  db = await ledger("self-transfer");
  const pending = await store.read(db);
  assert.deepEqual(pending.balance, before.balance);
  assert.deepEqual(pending.rows, before.rows);
  assert.equal(pending.queue[0].payee, fixture.bankB_upi_id);
  await finish("transfer", true);
  await assert.rejects(finish("transfer", true));
  const paid = await store.read(db);
  assert.deepEqual(paid.balance, { A: 399.85, B: 110.15 });
  assert.equal(paid.rows.length, before.rows.length + 1);
  assert.equal(paid.rows[0].category, "VAULT_TRANSFER");
  assert.equal(paid.rows[0].merchant, "First → Second · June");
  assert.ok(vaultFraction(paid.balance) > vaultFraction(before.balance));
  await begin("private", 399.85, false);
  await finish("private", true);
  await db.closeAsync();
  db = await ledger("self-transfer");
  const after = await store.read(db);
  assert.deepEqual(after.balance, { A: 0, B: 510 });
  assert.deepEqual(after.rows, paid.rows);
  assert.deepEqual(after.weights, before.weights);
  assert.deepEqual(after.queue, []);
  await db.closeAsync();
});
test("obsolete configuration is removed without changing accounts", async () => {
  let db = await ledger("remove-key");
  await setup(db, 125, 207);
  const before = await store.read(db);
  await db.withTransactionAsync(() =>
    db.execAsync(
      "ALTER TABLE user_config ADD COLUMN legacy_key_id TEXT; UPDATE user_config SET legacy_key_id='obsolete';",
    ),
  );
  await db.closeAsync();
  db = await ledger("remove-key");
  assert.deepEqual(await store.read(db), before);
  await db.closeAsync();
});
test("Vault deposits persist with optional ledger entries and no credit splits", async () => {
  let db = await ledger("deposits");
  await setup(db, 1500, 81.12);
  const before = await store.read(db);
  await db.withTransactionAsync(() =>
    store.topUpVault(db, 10.05, "  Interest  "),
  );
  const logged = await store.read(db);
  assert.deepEqual(logged.balance, { A: 1500, B: 91.17 });
  const deposit = logged.rows.find((t) => t.category === "VAULT_DEPOSIT")!;
  assert.equal(deposit.merchant, "Interest");
  assert.equal(deposit.type, "CREDIT");
  assert.equal(deposit.account, "B");
  assert.equal(deposit.amount, 10.05);
  assert.equal(
    realizedSaveRatio([
      { ...deposit, account: "A", category: "ESSENTIAL" },
      deposit,
    ]),
    0,
  );
  await db.withTransactionAsync(() =>
    store.topUpVault(db, 20.01, "Private", false),
  );
  await db.closeAsync();
  db = await ledger("deposits");
  const saved = await store.read(db);
  assert.deepEqual(saved.balance, { A: 1500, B: 111.18 });
  assert.deepEqual(saved.rows, logged.rows);
  assert.equal(saved.rows.length, before.rows.length + 1);
  assert.deepEqual(saved.queue, before.queue);
  assert.deepEqual(saved.weights, before.weights);
  for (const amount of [0, -1, 0.001, NaN, Infinity]) {
    await assert.rejects(
      store.topUpVault(db, amount, "", false),
      /valid deposit/,
    );
  }
  await assert.rejects(store.ingest(db, deposit, false), /No clear/);
  assert.deepEqual((await store.read(db)).balance, saved.balance);
  await db.closeAsync();
});
test("upgrading the old category constraint preserves past debits and posts each deposit once", async () => {
  const db = await open("legacy-deposits");
  await db.withTransactionAsync(() =>
    db.execAsync(`
    CREATE TABLE transactions(id TEXT PRIMARY KEY,type TEXT,amount REAL,merchant TEXT,
      category TEXT CHECK(category IN ('ESSENTIAL','RECURRING_BILL','IMPULSE','VAULT_TRANSFER')),
      timestamp INTEGER,is_recurring INTEGER,account TEXT,source TEXT,legacy_reference TEXT,spend_category TEXT);
    CREATE UNIQUE INDEX unique_gateway_payment ON transactions(legacy_reference);
    INSERT INTO transactions VALUES('old','DEBIT',25,'Apollo','ESSENTIAL',1,0,'B','gateway','pay_old','Medical');
    CREATE TABLE balances(account TEXT PRIMARY KEY,paise INTEGER NOT NULL);
    INSERT INTO balances VALUES('B',7500);
    CREATE TRIGGER post_balance AFTER INSERT ON transactions BEGIN UPDATE balances SET paise=0; END;
  `),
  );
  await store.initialize(db, false);
  await db.withTransactionAsync(() => store.topUpVault(db, 1.25, " "));
  const state = await store.read(db);
  assert.deepEqual(state.balance, { A: 0, B: 76.25 });
  assert.equal(state.rows[0].merchant, "Direct Vault Deposit");
  assert.equal(state.rows[1].utr, null);
  assert.equal(state.rows[1].spend_category, "Medical");
  await db.closeAsync();
});
test("web SQLite persists a trained offline split and balances across cold restarts and reset", async () => {
  let db = await ledger("primary");
  const fresh = await store.read(db);
  assert.equal(fresh.rows.length, 0);
  assert.equal(fresh.config.bankA_label, "");
  assert.equal(fresh.config.bankB_upi_id, "");
  assert.equal(vaultFraction(fresh.balance), 0);
  assert.equal(realizedSaveRatio(fresh.rows), null);
  await setup(db);
  await db.withTransactionAsync(async () => {
    await store.ingest(
      db,
      {
        type: "CREDIT",
        amount: 7300.25,
        merchant: "Client",
        category: "ESSENTIAL",
      },
      false,
      "new",
    );
    await store.prepare(db, "new", 2100.15, undefined, false);
    await store.ingest(
      db,
      { type: "DEBIT", amount: 300, merchant: "Bus", category: "ESSENTIAL" },
      false,
      "bus",
    );
  });
  await db.closeAsync();
  db = await ledger("primary");
  const saved = await store.read(db);
  assert.ok(!("legacy_key_id" in saved.config));
  assert.equal(saved.config.monthly_essentials, 3000);
  assert.deepEqual(saved.balance, { A: 7000.25, B: 0 });
  assert.equal(saved.weights.samples_learned, 1);
  assert.equal(saved.queue[0].status, "QUEUED_OFFLINE");
  assert.equal(saved.queue[0].final_lock, 2100.15);
  assert.equal(analyzeExpenditure(saved.rows).dailyEssentialBurn, 10);
  await db.withTransactionAsync(async () => {
    await store.sync(db, true);
    assert.equal((await store.read(db)).queue[0].status, "AWAITING_UPI");
    await store.prepare(db, "new", 2100.15);
    await store.resolveItem(db, "new", true);
  });
  await db.closeAsync();
  db = await ledger("primary");
  const paid = await store.read(db);
  assert.equal(paid.weights.samples_learned, 1);
  assert.deepEqual(paid.balance, { A: 4900.1, B: 2100.15 });
  assert.equal(realizedSaveRatio(paid.rows), 2100.15 / 7300.25);
  assert.equal(paid.queue.length, 0);
  const json = await store.exportLedger(db);
  assert.equal(json.includes("legacy_key_id"), false);
  assert.equal(JSON.parse(json).transfers[0].status, "COMPLETED");
  await store.wipe(db);
  await db.closeAsync();
  db = await ledger("primary");
  assert.deepEqual(
    await store
      .read(db)
      .then((x) => [
        x.balance,
        x.rows.length,
        x.config.onboarding_complete,
        x.weights.samples_learned,
        x.queue.length,
      ]),
    [{ A: 0, B: 0 }, 0, 0, 0, 0],
  );
  await db.closeAsync();
});
test("two browser tabs cannot overwrite each other with stale snapshots", async () => {
  const a = await open("settings"),
    b = await open("settings");
  await readPreferences(a);
  await assert.rejects(readPreferences(b), /another tab/);
  await savePreference(a, "app_lock", true);
  await a.closeAsync();
  await b.closeAsync();
  const c = await open("settings");
  assert.equal((await readPreferences(c)).locked, true);
  await c.closeAsync();
});
test("monthly floor, insufficient funds, due drip and isolated demo ledger", async () => {
  const db = await ledger("fresh");
  await setup(db, 100, 200);
  const { config, weights } = await store.read(db);
  const when = +new Date(2026, 3, 1);
  assert.equal(
    predictSavingsSplit(2000, [], weights, when, config.monthly_essentials)
      .lockInBankB,
    0,
  );
  await assert.rejects(
    db.withTransactionAsync(async () => {
      await store.ingest(
        db,
        { amount: 101, type: "DEBIT", merchant: "Cafe", category: "IMPULSE" },
        true,
      );
    }),
  );
  await db.withTransactionAsync(() => store.sync(db, true, config.next_drip));
  const q = (await store.read(db)).queue[0];
  await assert.rejects(
    db.withTransactionAsync(() => store.prepare(db, q.id, 250)),
  );
  assert.deepEqual((await store.read(db)).balance, { A: 100, B: 200 });
  const demo = await store.initialize(await open("sample"), true);
  assert.ok((await store.read(demo)).rows.length > 10);
  assert.equal((await store.read(db)).rows.length, 2);
  await db.closeAsync();
  await demo.closeAsync();
});

test("Virtual Vault persists offline splits, top-ups, drips and confirmed merchant payments", async () => {
  let db = await ledger("single-account");
  const config = {
    ...(await store.read(db)).config,
    ...fixture,
    bankB_label: "",
    bankB_upi_id: "",
    account_mode: "SINGLE_ACCOUNT" as const,
    drip_amount: 0,
  };
  const run = (work: () => Promise<void>) => db.withTransactionAsync(work);
  await assert.rejects(
    run(() => store.saveConfig(db, config, 20, 21)),
    /Protected/,
  );
  await run(() => store.saveConfig(db, config, 1000.05, 300.03));
  let state = await store.read(db);
  assert.equal(state.config.bankB_label, "Virtual Vault");
  assert.equal(state.config.bankB_upi_id, "");
  assert.equal(state.config.drip_amount, 0);
  assert.deepEqual(state.balance, { A: 700.02, B: 300.03 });
  await assert.rejects(run(() => store.moveVirtual(db, 700.03)));
  await run(() => store.moveVirtual(db, 100.02));
  state = await store.read(db);
  assert.deepEqual(state.balance, { A: 600, B: 400.05 });
  assert.equal(state.weights.samples_learned, 0);
  assert.equal(state.rows[0].merchant, "Virtual Lock");
  assert.equal(state.rows[0].category, "VAULT_TRANSFER");
  await run(async () => {
    await store.ingest(
      db,
      {
        type: "CREDIT",
        amount: 12000,
        category: "ESSENTIAL",
        merchant: "Salary",
      },
      false,
      "salary",
    );
  });
  const before = await store.read(db);
  assert.equal(before.queue[0].payee, "");
  await run(() => store.moveVirtual(db, 3100, "salary"));
  await assert.rejects(run(() => store.moveVirtual(db, 3100, "salary")));
  state = await store.read(db);
  assert.deepEqual(state.balance, { A: 9500, B: 3500.05 });
  assert.equal(state.weights.samples_learned, 1);
  assert.notEqual(
    state.weights.base_save_ratio,
    before.weights.base_save_ratio,
  );
  assert.equal(state.queue.length, 0);
  assert.equal(state.pending, null);
  await run(() =>
    store.saveConfig(db, { ...state.config, drip_amount: 250 }, 0, 0),
  );
  await run(async () =>
    store.sync(db, false, (await store.read(db)).config.next_drip),
  );
  const drip = (await store.read(db)).queue[0];
  assert.equal(drip.kind, "DRIP");
  await assert.rejects(run(() => store.moveVirtual(db, 1, drip.id)));
  await run(() => store.moveVirtual(db, 250, drip.id));
  const released = await store.read(db);
  assert.deepEqual(released.balance, { A: 9750, B: 3250.05 });
  assert.deepEqual(released.weights, state.weights);
  const p: PendingPayment = {
    id: "clinic",
    flowType: "VAULT_SPEND",
    amount: 480,
    payeeName: "Clinic",
    payeeUpiId: "clinic@bank",
    category: "Medical / Pharmacy",
    selectedApp: "PhonePe",
    createdAt: Date.now(),
  };
  await assert.rejects(
    run(() => store.stagePayment(db, { ...p, flowType: "VAULT_TRANSFER" })),
  );
  await run(() => store.stagePayment(db, p));
  await db.closeAsync();
  db = await ledger("single-account");
  state = await store.read(db);
  assert.equal(state.config.account_mode, "SINGLE_ACCOUNT");
  assert.deepEqual(state.balance, released.balance);
  assert.equal(state.pending?.id, p.id);
  await assert.rejects(
    run(() =>
      store.saveConfig(
        db,
        { ...state.config, ...fixture, account_mode: "TWO_ACCOUNT" },
        0,
        0,
      ),
    ),
    /pending payment/,
  );
  await run(() => store.finishPayment(db, p.id, true));
  await assert.rejects(run(() => store.finishPayment(db, p.id, true)));
  assert.deepEqual((await store.read(db)).balance, { A: 9750, B: 2770.05 });
  await run(() => store.reconcileBankA(db, 12520.05, 12000, "ESSENTIAL"));
  assert.deepEqual((await store.read(db)).balance, { A: 9229.95, B: 2770.05 });
  await run(() => store.reconcileBankA(db, 12000, 2100, "ESSENTIAL"));
  assert.deepEqual((await store.read(db)).balance, { A: 0, B: 2100 });
  await db.closeAsync();
});

test("existing accounts migrate to two-account mode and unstarted splits follow mode changes", async () => {
  let db = await ledger("mode-switch");
  await setup(db, 300, 400);
  await db.withTransactionAsync(async () => {
    await store.ingest(
      db,
      {
        type: "CREDIT",
        amount: 5000,
        category: "ESSENTIAL",
        merchant: "Stipend",
      },
      true,
      "stipend",
    );
    await db.execAsync("ALTER TABLE user_config DROP COLUMN account_mode");
  });
  await db.closeAsync();
  db = await ledger("mode-switch");
  const initial = await store.read(db);
  assert.equal(initial.config.account_mode, "TWO_ACCOUNT");
  await db.withTransactionAsync(() =>
    store.saveConfig(
      db,
      { ...initial.config, account_mode: "SINGLE_ACCOUNT" },
      0,
      0,
    ),
  );
  const one = await store.read(db);
  assert.equal(one.queue[0].payee, "");
  assert.equal(one.config.bankB_upi_id, "");
  assert.deepEqual(one.balance, initial.balance);
  const two = { ...one.config, account_mode: "TWO_ACCOUNT" as const };
  await assert.rejects(
    db.withTransactionAsync(() => store.saveConfig(db, two, 0, 0)),
  );
  await db.withTransactionAsync(() =>
    store.saveConfig(db, { ...two, ...fixture }, 0, 0),
  );
  const restored = await store.read(db);
  assert.deepEqual(restored, initial);
  await assert.rejects(
    db.withTransactionAsync(() => store.moveVirtual(db, 500, "stipend")),
  );
  await db.closeAsync();
});

import {
  parseAlert,
  parseStatement,
  ingestAlerts,
  postBatch,
  duplicates,
  RawAlertEvent,
} from "../src/services/autoLedgerIngestor";

test("manual spend, live alerts and queued splits survive a cold restart exactly once", async () => {
  let db = await ledger("alerts-live");
  await setup(db, 1000, 600);
  const run = (f: () => Promise<void>) => db.withTransactionAsync(f);
  const initial = await store.read(db);
  assert.equal(initial.config.auto_notif_enabled, 0);
  assert.equal(initial.config.auto_sms_enabled, 0);
  await run(async () => {
    await store.saveConfig(
      db,
      {
        ...initial.config,
        bankA_last4: "0041",
        bankB_last4: "9034",
        bankB_label: "Axis",
      },
      0,
      0,
    );
    await store.ingest(
      db,
      {
        type: "DEBIT",
        merchant: "Mess",
        amount: 100.01,
        category: "ESSENTIAL",
      },
      false,
    );
    await db.runAsync(
      "UPDATE user_config SET auto_sms_enabled=1,auto_notif_enabled=1",
    );
  });
  const at = Date.now();
  const alerts: RawAlertEvent[] = [
    {
      id: "sms:1",
      source: "AUTO_SMS",
      text: "HDFC a/c XX0041 debited INR 51 at ZOMATO UPI Ref 123456789012",
      at,
    },
    {
      id: "n:1",
      source: "AUTO_NOTIF",
      text: "Sent ₹51 to Zomato",
      at: at + 120000,
    },
    {
      id: "sms:2",
      source: "AUTO_SMS",
      text: "INR 51 debited at Zomato UTR 123456789012",
      at: at + 170000,
    },
    {
      id: "sms:3",
      source: "AUTO_SMS",
      text: "Rs. 25 debited from A/C **9034 at Metro",
      at,
    },
    {
      id: "sms:4",
      source: "AUTO_SMS",
      text: "Rs 250.10 credited to A/C XXX0041 from Client",
      at,
    },
    {
      id: "n:2",
      source: "AUTO_NOTIF",
      text: "Axis Bank received ₹20 from Sam",
      at,
    },
    {
      id: "n:3",
      source: "AUTO_NOTIF",
      text: "OTP 111111 to send ₹120. Paid ₹120",
      at,
    },
  ];
  await run(async () => {
    const result = await ingestAlerts(db, alerts, false);
    assert.equal(result.count, 4);
    assert.equal(result.ack.length, alerts.length);
  });
  await db.closeAsync();
  db = await ledger("alerts-live");
  await run(async () => {
    assert.equal((await ingestAlerts(db, alerts, true)).count, 0);
  });
  const state = await store.read(db);
  assert.deepEqual(state.balance, { A: 1099.09, B: 595 });
  assert.equal(state.rows.filter((t) => t.type === "DEBIT").length, 3);
  assert.equal(state.rows.find((t) => t.id === "sms:1")?.category, "IMPULSE");
  assert.equal(state.rows.find((t) => t.id === "sms:1")?.utr, "123456789012");
  assert.equal(state.rows.find((t) => t.id === "sms:3")?.account, "B");
  assert.equal(state.queue.length, 1);
  assert.equal(state.queue[0].id, "sms:4");
  assert.equal(state.config.last_auto_event_at, new Date(at).toISOString());
  await db.closeAsync();
});
test("statement-only imports preserve balances, quoted CSV fields, UTRs and category edits", async () => {
  let db = await ledger("imports");
  await setup(db, 400, 500);
  const config = { ...(await store.read(db)).config, bankB_last4: "9034" };
  const csv =
    'Date,Narration,Withdrawal Amt.,Deposit Amt.,Account,Reference\n18/12/2026,"Rent, room 2","1,250.01",,XX9034,012345678901\n2026-12-16,Interest,,50,XX1122,\ninvalid,Transfer,,22,,';
  const { items, skipped } = parseStatement(config, csv);
  assert.equal(skipped, 1);
  assert.equal(items.length, 2);
  assert.equal(items[0].merchant, "Rent, room 2");
  assert.equal(items[0].account, "B");
  assert.equal(items[0].utr, "012345678901");
  items[0].category = "ESSENTIAL";
  await db.withTransactionAsync(async () => {
    assert.equal((await postBatch(db, items, false, false)).count, 2);
  });
  await db.closeAsync();
  db = await ledger("imports");
  const state = await store.read(db);
  assert.deepEqual(state.balance, { A: 400, B: 500 });
  assert.equal(
    state.rows.find((t) => t.id === items[0].id)?.category,
    "ESSENTIAL",
  );
  assert.deepEqual(duplicates(parseStatement(config, csv).items, state), [
    "Duplicate",
    "Duplicate",
  ]);
  const adjusted = parseStatement(
    config,
    "Date,Description,Debit,Credit\n18-Dec-2026,Tea,20.15,\n18-Dec-2026,Pay,,100",
  );
  await db.withTransactionAsync(async () => {
    await postBatch(db, adjusted.items, true, false);
  });
  const sms = parseAlert(
    config,
    "A/c XX9034 debited Rs 10 at Metro on 12-12-26",
  )!;
  assert.equal(new Date(sms.timestamp).getFullYear(), 2026);
  await db.withTransactionAsync(async () => {
    assert.equal(
      (await postBatch(db, [sms, { ...sms, id: "duplicate" }], true, true))
        .count,
      1,
    );
  });
  const saved = await store.read(db);
  assert.deepEqual(saved.balance, { A: 479.85, B: 490 });
  assert.equal(saved.queue.length, 0);
  for (const word of [
    "OTP",
    "one time password",
    "verification code",
    "CVV",
    "do not share",
    "login code",
  ])
    assert.equal(parseAlert(config, word + " paid ₹50"), null);
  assert.equal(parseAlert(config, "Available balance is INR 500"), null);
  await db.closeAsync();
});
test("pending handoffs defer alerts until confirmation and self transfers never double post", async () => {
  const db = await ledger("alert-pending");
  await setup(db, 1000, 500);
  const at = Date.now();
  const alert: RawAlertEvent = {
    id: "received",
    source: "AUTO_SMS",
    text: "Rs 100 credited to A/c XX9034",
    at,
  };
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE user_config SET auto_sms_enabled=1,bankB_last4='9034'",
    );
    await store.stagePayment(db, {
      id: "fund",
      amount: 100,
      flowType: "VAULT_TRANSFER",
      category: "VAULT_TRANSFER",
      selectedApp: "PhonePe",
      payeeName: "Second",
      payeeUpiId: fixture.bankB_upi_id,
      createdAt: at,
    });
    assert.deepEqual((await ingestAlerts(db, [alert], true)).ack, []);
    await store.finishPayment(db, "fund", true);
    const result = await ingestAlerts(
      db,
      [alert, { ...alert, id: "sent", text: "Rs 100 debited from A/c XX1234" }],
      true,
    );
    assert.equal(result.count, 0);
    assert.equal(result.ack.length, 2);
  });
  assert.deepEqual((await store.read(db)).balance, { A: 900, B: 600 });
  await db.closeAsync();
});
