import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import type { SQLiteDatabase } from "expo-sqlite";
import * as store from "../src/db/database";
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
  razorpay_key_id: "rzp_test_abcdefgh123456",
};
async function setup(db: SQLiteDatabase, a = 0, b = 0) {
  const { config } = await store.read(db);
  await db.withTransactionAsync(() =>
    store.saveConfig(db, { ...config, ...fixture }, a, b),
  );
}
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
  assert.equal(saved.config.razorpay_key_id, fixture.razorpay_key_id);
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
  assert.equal(json.includes(fixture.razorpay_key_id), false);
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
test("stateless Razorpay verification checks the amount even across function instances", async () => {
  const { createGateway } = require("../preview/razorpay.cjs");
  const key = fixture.razorpay_key_id;
  const gateway = () =>
    createGateway(
      key,
      "fake",
      async () => ({
        ok: true,
        json: async () => ({
          id: "order_sample",
          amount: 75000,
          currency: "INR",
        }),
      }),
      true,
    );
  const order = await gateway()("/order", { keyId: key, amount: 75000 });
  const body = {
    proof: order.proof,
    amount: 75000,
    razorpay_order_id: order.id,
    razorpay_payment_id: "pay_sample",
    razorpay_signature: require("node:crypto")
      .createHmac("sha256", "fake")
      .update("order_sample|pay_sample")
      .digest("hex"),
  };
  assert.equal((await gateway()("/verify", body)).ok, true);
  assert.equal(
    (await gateway()("/verify", { ...body, amount: 5000 })).ok,
    false,
  );
  assert.equal(
    (
      await gateway()("/verify", {
        ...body,
        proof: { ...order.proof, until: 1 },
      })
    ).ok,
    false,
  );
});
