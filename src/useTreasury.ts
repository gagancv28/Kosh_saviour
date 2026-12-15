import { useEffect, useRef, useState } from "react";
import { NativeModules, AppState, Platform } from "react-native";
import {
  launchWeb,
  canCheckout,
  openRazorpayCheckout,
  VaultPayment,
  Host,
} from "./services/razorpayService";
import type { CheckoutState } from "./components/CheckoutHost";
import { openDatabaseAsync, SQLiteDatabase } from "expo-sqlite";
import * as db from "./db/database";
import { readPreferences, savePreference } from "./db/preferences";
import * as LocalAuthentication from "expo-local-authentication";
import { downloadLedger, clearLocalExtras } from "./services/files";
import { Config, Entry, SyncCategory } from "./types";
import {
  subscribe,
  notifyCredit,
  scheduleDrip,
} from "./services/offlineSyncManager";
import { triggerVaultTransfer } from "./services/upiService";
import * as Linking from "expo-linking";
import { vaultRequest } from "./services/paymentRules";
const alerts = NativeModules.BankAlerts;
type Work = (d: SQLiteDatabase) => Promise<unknown>;
export function useTreasury() {
  // The Android photo picker can background Kosh and unmount the locked form.
  // Keep only the picker URI in memory until the Vault tab resumes.
  const [qrImage, setQrImage] = useState("");
  const [locked, setLocked] = useState(false),
    [appLock, setAppLock] = useState(false),
    [savingLock, setSavingLock] = useState(false);
  const requiresLock = useRef(false),
    prompting = useRef(false);
  const [checkout, setCheckout] = useState<CheckoutState>();
  const [data, set] = useState<db.Data>(),
    [demo, setDemo] = useState(true),
    [online, setOnline] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tab, go] = useState(0);
  const ref = useRef<SQLiteDatabase | null>(null),
    net = useRef(false),
    profile = useRef(true),
    stores = useRef(new Map<boolean, SQLiteDatabase>()),
    switching = useRef(false),
    prefs = useRef<SQLiteDatabase | null>(null),
    serial = useRef(Promise.resolve()),
    lock = useRef(false);
  function run(fn: () => Promise<void>) {
    const task = serial.current.then(fn);
    serial.current = task.catch((e) => {
      setError(e instanceof Error ? e.message : "Local storage error");
    });
    return task;
  }
  async function transaction(work: Work) {
    const d = ref.current!;
    await d.withTransactionAsync(async () => {
      await work(d);
      await db.sync(d, net.current);
    });
    set(await db.read(d));
  }
  async function load(sample: boolean) {
    setQrImage("");
    const next = stores.current.get(sample) ?? (await db.openStore(sample));
    stores.current.set(sample, next);
    await next.withTransactionAsync(() => db.sync(next, net.current));
    const state = await db.read(next);
    const c = state.config;
    await savePreference(prefs.current!, "demo", sample);
    ref.current = next;
    profile.current = sample;
    alerts?.configure(
      sample ? "" : c.alerts_package,
      sample ? "" : c.account_suffix,
    );
    setDemo(sample);
    set(state);
    go(0);
  }
  function dispatch(work: Work) {
    if (switching.current) return Promise.resolve(false);
    setError("");
    const owner = ref.current;
    return run(async () => {
      if (owner !== ref.current) throw Error("Ledger changed. Please retry.");
      await transaction(work);
    }).then(
      () => true,
      () => false,
    );
  }
  function poll() {
    if (!ref.current || AppState.currentState !== "active") return;
    void run(async () => {
      const d = ref.current!,
        c = (await d.getFirstAsync<Config>("SELECT * FROM user_config"))!;
      if (c.drip_amount && Date.now() >= c.next_drip)
        await transaction(async () => {});
      if (profile.current || !c.alerts_package || !alerts) return;
      const batch = JSON.parse(await alerts.pending()) as Record<
        string,
        string
      >;
      for (const [id, json] of Object.entries(batch)) {
        const { text, at } = JSON.parse(json);
        let n: number | undefined;
        await transaction(async (d) => {
          n = await db.ingest(d, text, net.current, id, true, at);
        });
        alerts.ack(id);
        if (n && !net.current) void notifyCredit(n).catch(() => {});
      }
    }).catch(() => {});
  }
  function init() {
    void run(async () => {
      setError("");
      const p = (prefs.current = await openDatabaseAsync("preferences.db"));
      const settings = await readPreferences(p);
      profile.current = settings.demo;
      requiresLock.current = settings.locked;
      setAppLock(settings.locked);
      if (settings.locked) {
        setLocked(true);
        return;
      }
      await load(settings.demo);
    }).catch(() => {});
  }
  async function unlock() {
    if (!ref.current) await run(() => load(profile.current));
    setLocked(false);
  }
  async function toggleLock() {
    if (savingLock || switching.current) return;
    setSavingLock(true);
    try {
      const enabled = !requiresLock.current;
      if (enabled && Platform.OS !== "web") {
        const level = await LocalAuthentication.getEnrolledLevelAsync();
        if (level === LocalAuthentication.SecurityLevel.NONE) {
          setError(
            "Set a device PIN or enroll a biometric before enabling App Lock.",
          );
          return;
        }
      }
      await run(() => savePreference(prefs.current!, "app_lock", enabled));
      requiresLock.current = enabled;
      setAppLock(enabled);
    } catch {
      setError(
        "Could not change App Lock. Check your device security settings.",
      );
    } finally {
      setSavingLock(false);
    }
  }
  function lockNow() {
    if (requiresLock.current) setLocked(true);
  }
  useEffect(() => {
    init();
    const off = subscribe((v) => {
      net.current = v;
      setOnline(v);
      if (ref.current)
        void run(() => transaction(async () => {})).catch(() => {});
    });
    const tick = setInterval(poll, 4000);
    const sub = AppState.addEventListener("change", (v) => {
      if (Platform.OS !== "web" && v === "background" && !prompting.current)
        lockNow();
      if (v === "active") poll();
    });
    return () => {
      off();
      clearInterval(tick);
      sub.remove();
    };
  }, []);
  async function switchMode() {
    if (lock.current || switching.current) return;
    setError("");
    switching.current = true;
    setBusy(true);
    await run(async () => {
      await load(!profile.current);
      void scheduleDrip((await db.read(ref.current!)).config).catch(() => {});
    })
      .catch(() => {})
      .finally(() => {
        switching.current = false;
        setBusy(false);
      });
  }
  async function ingest(text: string | Entry) {
    let n: number | undefined;
    const ok = await dispatch(async (d) => {
      n = await db.ingest(d, text, net.current);
    });
    if (ok && n && !net.current)
      void notifyCredit(n).catch(() =>
        setError("Saved locally. Notification unavailable."),
      );
    return ok;
  }
  async function exportData() {
    try {
      let json = "";
      await run(async () => {
        json = await db.exportLedger(ref.current!);
      });
      await downloadLedger(json);
      return true;
    } catch {
      setError(
        "Unable to export ledger. Check file sharing and available storage.",
      );
      return false;
    }
  }
  async function resetAll() {
    if (switching.current || lock.current) return;
    switching.current = true;
    setBusy(true);
    try {
      await run(async () => {
        alerts?.configure("", "");
        for (const sample of [true, false]) {
          const d =
            stores.current.get(sample) ??
            (await openDatabaseAsync(sample ? "kosh-demo.db" : "kosh.db"));
          stores.current.set(sample, d);
          await d.execAsync("PRAGMA secure_delete=ON");
          await db.wipe(d);
          if (sample) {
            stores.current.delete(true);
            await d.closeAsync();
          }
        }
        await savePreference(prefs.current!, "app_lock", false);
        requiresLock.current = false;
        setAppLock(false);
        setError("");
        await clearLocalExtras().catch(() =>
          setError("Unable to clear device reminders."),
        );
        await db.initialize(stores.current.get(false)!, false);
        await load(false);
      });
    } catch {
      setError(
        "Reset incomplete. Close any other Kosh tabs, reload and try again.",
      );
    } finally {
      switching.current = false;
      setBusy(false);
    }
  }
  async function save(c: Config, a: number, b: number) {
    if (await dispatch((d) => db.saveConfig(d, c, a, b))) {
      alerts?.configure(
        demo ? "" : c.alerts_package,
        demo ? "" : c.account_suffix,
      );
      void scheduleDrip(c).catch(() =>
        setError("Rules saved. Reminder unavailable."),
      );
      if (!data?.config.onboarding_complete) go(0);
      return true;
    }
    return false;
  }
  const resolve = (id: string, paid: boolean, retry = false) =>
    dispatch((d) => db.resolveItem(d, id, paid, retry));
  const nativeHost: Host = (options) =>
    new Promise((resolve, reject) => {
      let closed = false;
      setCheckout({
        options,
        finish: (result) => {
          if (closed) return;
          closed = true;
          setCheckout(undefined);
          if (result === "error") reject(Error("Checkout failed."));
          else resolve(result);
        },
      });
    });
  async function payVault(p: VaultPayment, sandbox: boolean) {
    if (
      lock.current ||
      switching.current ||
      demo !== profile.current ||
      !data ||
      data.queue.some((q) => q.launched)
    )
      throw Error("Resolve pending payments first.");
    if (!sandbox && !net.current) throw Error("Offline.");
    lock.current = true;
    setBusy(true);
    try {
      const receipt = sandbox
        ? null
        : await openRazorpayCheckout(
            p,
            Platform.OS === "web" ? launchWeb : nativeHost,
          );
      if (!sandbox && !receipt) return null;
      if (sandbox && !demo)
        return {
          id: "",
          merchant: p.merchantName || p.merchantUpiId,
          amount: p.amountInRupees,
        };
      if (!(await dispatch((d) => db.debitVault(d, p, receipt))))
        throw Error("Ledger update failed.");
      return {
        id: receipt?.id || "",
        merchant: p.merchantName || p.merchantUpiId,
        amount: p.amountInRupees,
      };
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function webTransfer(amount: number, note: string, splitId?: string) {
    if (!data || lock.current || switching.current || demo !== profile.current)
      return;
    const { config: c, balance, queue } = data;
    if (!canCheckout(net.current, amount)) {
      setError(
        !net.current
          ? "Connect to the internet to open test checkout."
          : amount < 1
            ? "Test checkout requires at least ₹1."
            : "Razorpay test checkout is unavailable in this build.",
      );
      return;
    }
    if (amount > balance.A || queue.some((q) => q.launched)) {
      setError("Check Bank A funds and pending transfers.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const receipt = await openRazorpayCheckout(
        {
          amountInRupees: amount,
          bankALabel: c.bankA_label,
          bankBLabel: c.bankB_label,
          bankBUpiId: c.bankB_upi_id,
        },
        launchWeb,
      );
      if (!receipt) {
        setError("Checkout closed. No transfer recorded.");
        return;
      }
      const saved = await dispatch((d) =>
        db.completeTestTransfer(
          d,
          amount,
          c.bankB_upi_id,
          receipt.id,
          note,
          splitId,
        ),
      );
      if (!saved)
        setError(
          "Could not record test payment " +
            receipt.id +
            ". Check the ledger before retrying.",
        );
    } catch {
      setError("Test checkout did not complete. No transfer recorded.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function fundVault(amount: number, note: string, log: boolean) {
    if (Platform.OS === "web") return webTransfer(amount, note);
    if (!data || lock.current || switching.current || demo !== profile.current)
      return;
    const c = data.config;
    const sandbox = demo || !net.current;
    const id = db.uid();
    lock.current = true;
    setBusy(true);
    try {
      if (
        !(await dispatch((d) =>
          db.beginFunding(d, id, amount, c.bankB_upi_id, note, log, sandbox),
        )) ||
        sandbox
      )
        return;
      const url = vaultRequest(c.bankB_upi_id, c.bankB_label, amount);
      try {
        await Linking.openURL(url);
      } catch {
        await dispatch(async (d) => {
          await db.resolveItem(d, id, false);
          await db.beginFunding(d, id, amount, c.bankB_upi_id, note, log, true);
        });
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function pay(id: string, n: number) {
    if (lock.current || switching.current || demo !== profile.current) return;
    if (
      Platform.OS === "web" &&
      data?.queue.some((q) => q.id === id && q.kind === "LOCK")
    )
      return webTransfer(n, "", id);
    if (!net.current) {
      setError("Connect to the internet before paying.");
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const q = data!.queue.find((x) => x.id === id);
      if (!q || !(await dispatch((d) => db.prepare(d, id, n)))) return;
      go(0);
      const outcome = await triggerVaultTransfer(q!.payee, n, demo, q!.kind);
      if (outcome !== "opened")
        await resolve(id, demo && outcome === "sandbox", true);
    } catch {
      setError("Check your UPI history before resolving this payment.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const confirm = (id: string, n: number) =>
    dispatch((d) => db.prepare(d, id, n, undefined, false));
  return {
    appLock,
    qrImage,
    setQrImage,
    locked,
    unlock,
    toggleLock,
    savingLock,
    lockNow,
    authenticatePayment: async (amount: string) => {
      prompting.current = true;
      try {
        return await LocalAuthentication.authenticateAsync({
          promptMessage: "Approve vault payment of " + amount,
          disableDeviceFallback: false,
          fallbackLabel: "Use device PIN",
        });
      } finally {
        prompting.current = false;
      }
    },
    data,
    demo,
    online,
    busy,
    tab,
    go,
    error,
    setError,
    init,
    switchMode,
    ingest,
    save,
    exportData,
    resetAll,
    resolve,
    pay,
    checkout,
    payVault,
    fundVault,
    reconcileBankA: (tracked: number, actual: number, category: SyncCategory) =>
      dispatch((d) => db.reconcileBankA(d, tracked, actual, category)),
    receiveVault: (amount: number, note: string) =>
      dispatch((d) => db.topUpVault(d, amount, note)),
    confirm,
  };
}
export type Treasury = ReturnType<typeof useTreasury> & { data: db.Data };
