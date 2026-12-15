import { money, Tx, Weights } from "../types";
const day = 86400000;
const clamp = (n: number, l: number, h: number) => Math.max(l, Math.min(h, n));
export function analyzeExpenditure(transactions: Tx[], now = Date.now()) {
  const today = new Date(now),
    last = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const remainingDays = last - today.getDate() + 1;
  const groups = new Map<string, Tx[]>();
  const rows = transactions.filter(
    (t) =>
      t.account !== "B" &&
      t.type === "DEBIT" &&
      t.category !== "VAULT_TRANSFER" &&
      t.timestamp <= now,
  );
  for (const t of rows) {
    const key = t.merchant.trim().toLowerCase();
    if (
      !key ||
      t.source === "balance_sync" ||
      t.category === "IMPULSE" ||
      (["bank alert", "expense"].includes(key) && !t.is_recurring)
    )
      continue;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const recurringBills: { merchant: string; amount: number; due: number }[] =
      [],
    fixed = new Set<string>();
  for (const group of groups.values()) {
    group.sort((a, b) => b.timestamp - a.timestamp);
    const [a, b] = group;
    if (now - a.timestamp > 35 * day) continue;
    const interval = b ? (a.timestamp - b.timestamp) / day : 0;
    if (
      a.is_recurring ||
      a.category === "RECURRING_BILL" ||
      (b &&
        interval >= 26 &&
        interval <= 33 &&
        Math.abs(a.amount - b.amount) <= a.amount * 0.05)
    ) {
      const d = new Date(a.timestamp);
      const due = new Date(
        d.getFullYear(),
        d.getMonth() + 1,
        Math.min(
          d.getDate(),
          new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate(),
        ),
      );
      recurringBills.push({
        merchant: a.merchant,
        amount: a.amount,
        due: +due,
      });
      group
        .filter((t) => Math.abs(t.amount - a.amount) <= a.amount * 0.05)
        .forEach((t) => fixed.add(t.id));
    }
  }
  const upcomingBills = money(
    recurringBills
      .filter(
        (b) => b.due < +new Date(today.getFullYear(), today.getMonth() + 1, 1),
      )
      .reduce((s, b) => s + b.amount, 0),
  );
  const dailyEssentialBurn = money(
    rows
      .filter(
        (t) =>
          t.timestamp > now - 30 * day &&
          t.category === "ESSENTIAL" &&
          !fixed.has(t.id) &&
          !t.is_recurring,
      )
      .reduce((s, t) => s + t.amount, 0) / 30,
  );
  return { dailyEssentialBurn, remainingDays, recurringBills, upcomingBills };
}
export function predictSavingsSplit(
  creditAmount: number,
  transactions: Tx[],
  weights: Weights,
  now = Date.now(),
  monthlyEssentials = 0,
) {
  const a = analyzeExpenditure(transactions, now);
  const baseline = (monthlyEssentials * a.remainingDays) / 30;
  const observed = a.upcomingBills + a.dailyEssentialBurn * a.remainingDays;
  const requiredSurvivalBuffer =
    Math.max(observed, baseline) * weights.safety_buffer_multiplier;
  const rawDisposable = Math.max(0, creditAmount - requiredSurvivalBuffer);
  const target = creditAmount * weights.base_save_ratio;
  const lockInBankB =
    Math.floor(
      Math.min(
        rawDisposable,
        target * 0.8 +
          (rawDisposable * 0.2) / Math.max(1, weights.burn_sensitivity),
      ) * 100,
    ) / 100;
  return {
    keepInBankA: money(creditAmount - lockInBankB),
    lockInBankB,
    reasoningBullets: [
      "Essentials · " +
        a.remainingDays +
        " days × ₹" +
        a.dailyEssentialBurn +
        " / day",
      "Bills left this month · ₹" + a.upcomingBills,
      ...(baseline > observed
        ? ["Monthly essentials floor · ₹" + monthlyEssentials]
        : []),
      "Reserve incl. safety margin · ₹" + Math.ceil(requiredSurvivalBuffer),
      "Personal savings target · " +
        Math.round(weights.base_save_ratio * 100) +
        "%",
    ],
    confidenceScore: Math.min(
      0.95,
      0.25 +
        Math.min(
          30,
          new Set(
            transactions
              .filter(
                (t) =>
                  t.timestamp > now - 30 * day &&
                  t.timestamp <= now &&
                  t.type === "DEBIT" &&
                  t.account !== "B" &&
                  t.category !== "VAULT_TRANSFER",
              )
              .map((t) => new Date(t.timestamp).toDateString()),
          ).size,
        ) *
          0.015 +
        weights.samples_learned * 0.025,
    ),
  };
}
export function trainFromUserFeedback(
  creditAmount: number,
  predictedLock: number,
  actualUserSelectedLock: number,
  weights: Weights,
): Weights {
  if (creditAmount <= 0 || actualUserSelectedLock === predictedLock)
    return weights;
  const error = (predictedLock - actualUserSelectedLock) / creditAmount,
    alpha = 0.08,
    l2 = 0.01;
  return {
    ...weights,
    base_save_ratio: clamp(
      weights.base_save_ratio - alpha * (error + l2 * weights.base_save_ratio),
      0.15,
      0.85,
    ),
    safety_buffer_multiplier: clamp(
      weights.safety_buffer_multiplier +
        alpha * (error - l2 * (weights.safety_buffer_multiplier - 1)),
      1,
      2,
    ),
    samples_learned: weights.samples_learned + 1,
  };
}
export function realizedSaveRatio(rows: Tx[]) {
  let income = 0,
    netVault = 0;
  for (const t of rows) {
    if (
      t.source === "opening" ||
      t.id === "opening" ||
      t.category === "VAULT_DEPOSIT"
    )
      continue;
    if (
      t.account === "A" &&
      t.type === "CREDIT" &&
      t.category !== "VAULT_TRANSFER"
    )
      income += t.amount;
    if (t.account === "B")
      netVault += t.type === "CREDIT" ? t.amount : -t.amount;
  }
  return income > 0 ? netVault / income : null;
}
