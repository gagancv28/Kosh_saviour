import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import {
  Payment,
  AppName,
  launchUpi,
  copyAndOpenHint,
  openAppHome,
  isMerchantQr,
  startWebCopy,
  readWebCopy,
  commitWebCopy,
  clearWebCopy,
  copyBannerText,
} from "./services/upiService";
import { openDatabaseAsync, SQLiteDatabase } from "expo-sqlite";
import * as db from "./db/database";
import { readPreferences, savePreference } from "./db/preferences";
import * as LocalAuthentication from "expo-local-authentication";
import { downloadLedger, clearLocalExtras } from "./services/files";
import { Config, Entry, SyncCategory, rupees } from "./types";
import {
  subscribe,
  notifyCredit,
  scheduleDrip,
} from "./services/offlineSyncManager";
import * as tracker from "../modules/kosh-tracker";
import {
  ingestAlerts,
  postBatch,
  Candidate,
} from "./services/autoLedgerIngestor";
const alerts = tracker.native;
type Work = (d: SQLiteDatabase) => Promise<unknown>;
export function useTreasury() {
  // Keep only the picker URI in memory until the Vault tab resumes.
  const [qrImage, setQrImage] = useState("");
  const [locked, setLocked] = useState(false),
    [appLock, setAppLock] = useState(false),
    [savingLock, setSavingLock] = useState(false);
  const requiresLock = useRef(false);
  const [chooser, choose] = useState<Payment>();
  const [copyBanner, setCopyBanner] = useState("");
  const [notice, setNotice] = useState("");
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
    choose(undefined);
    setNotice("");
    const next = stores.current.get(sample) ?? (await db.openStore(sample));
    stores.current.set(sample, next);
    const recovery = Platform.OS === "web" ? readWebCopy(sample) : null;
    if (recovery?.payment) {
      try {
        await next.withTransactionAsync(() =>
          db.stagePayment(next, recovery.payment!),
        );
        commitWebCopy(sample, recovery);
      } catch {
        clearWebCopy(sample);
        setError(
          "Could not restore the handoff. Check your UPI history before retrying.",
        );
      }
    }
    await next.withTransactionAsync(() => db.sync(next, net.current));
    const state = await db.read(next);
    setCopyBanner(
      state.pending &&
        recovery?.id === state.pending.id &&
        recovery.app === state.pending.selectedApp
        ? copyBannerText(state.pending, recovery.copied)
        : "",
    );
    const c = state.config;
    await savePreference(prefs.current!, "demo", sample);
    ref.current = next;
    profile.current = sample;
    alerts?.configure(
      !sample && !!c.auto_sms_enabled,
      !sample && !!c.auto_notif_enabled,
      false,
    );
    setDemo(sample);
    set(state);
    go(0);
    if (alerts && !sample && c.onboarding_complete)
      void syncAlerts().catch(() => {});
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
    }).catch(() => {});
  }
  function syncAlerts() {
    let count = 0;
    return run(async () => {
      if (!alerts || !ref.current || profile.current) return;
      const events = await tracker.drainPendingEvents();
      if (!events.length) return;
      let ack: string[] = [];
      await transaction(async (d) => {
        const result = await ingestAlerts(d, events, net.current);
        count = result.count;
        ack = result.ack;
      });
      if (ack.length) await alerts.ack(ack);
    }).then(() => count);
  }
  async function setTracking(kind: "sms" | "notif", enabled: boolean) {
    if (!alerts || demo) return false;
    let sms = false,
      notif = false;
    const ok = await dispatch(async (d) => {
      const column = kind === "sms" ? "auto_sms_enabled" : "auto_notif_enabled";
      await d.runAsync(
        "UPDATE user_config SET " + column + "=?",
        Number(enabled),
      );
      const { config } = await db.read(d);
      sms = !!config.auto_sms_enabled;
      notif = !!config.auto_notif_enabled;
    });
    if (ok) alerts.configure(sms, notif, false);
    return ok;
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
    const drain = () => {
      if (AppState.currentState === "active") void syncAlerts().catch(() => {});
    };
    const listener = alerts?.addListener("onPending", drain);
    const tick = setInterval(poll, 4000);
    const sub = AppState.addEventListener("change", (v) => {
      // Resume only refreshes data, including pending UPI confirmations.
      // Only init and Lock now can lock an open session.
      if (v === "active") {
        poll();
        drain();
        refreshPayment();
      }
    });
    function refreshPayment() {
      if (Platform.OS === "web" && document.hidden) return;
      if (ref.current)
        void run(async () => {
          set(await db.read(ref.current!));
        }).catch(() => {});
    }
    if (Platform.OS === "web")
      document.addEventListener("visibilitychange", refreshPayment);
    return () => {
      if (Platform.OS === "web")
        document.removeEventListener("visibilitychange", refreshPayment);
      off();
      clearInterval(tick);
      listener?.remove();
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
        alerts?.configure(false, false, true);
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
        if (Platform.OS === "web") {
          clearWebCopy(true);
          clearWebCopy(false);
        }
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
  function openChooser(details: Omit<Payment, "id" | "createdAt">) {
    if (!data || lock.current || switching.current) return;
    if (data.pending || data.queue.some((q) => q.launched)) {
      setError("Review your pending payment first.");
      return;
    }
    const fromVault =
      details.flowType === "VAULT_SPEND" || details.flowType === "DRIP";
    if (details.amount > (fromVault ? data.balance.B : data.balance.A)) {
      setError("Insufficient balance.");
      return;
    }
    setNotice("");
    setError("");
    setCopyBanner("");
    choose({ ...details, id: db.uid(), createdAt: Date.now() });
  }
  async function handoff(selectedApp: AppName, direct = false) {
    if (!chooser || lock.current) return;
    lock.current = true;
    setBusy(true);
    const p = { ...chooser, selectedApp };
    setCopyBanner("");
    setError("");
    try {
      const home =
        !direct &&
        selectedApp !== "Manual" &&
        selectedApp !== "Any UPI App" &&
        !isMerchantQr(p)
          ? selectedApp
          : undefined;
      if (home && Platform.OS === "web") {
        const record = startWebCopy(p, home, demo);
        setCopyBanner(copyBannerText(p, record.copied));
        if (await dispatch((d) => db.stagePayment(d, p))) {
          choose(undefined);
          commitWebCopy(demo, record);
        } else {
          setError(
            "Could not save the pending payment. Reload and check your UPI history before retrying.",
          );
        }
        return;
      }
      if (home) {
        try {
          setCopyBanner(await copyAndOpenHint(p, home));
        } catch {
          setError(
            "Copy unavailable. Select the UPI ID above and copy it manually.",
          );
          return;
        }
      }
      if (!(await dispatch((d) => db.stagePayment(d, p)))) return;
      if (Platform.OS === "web") clearWebCopy(demo);
      choose(undefined);
      if (home) await openAppHome(home);
      else if (selectedApp !== "Manual") await launchUpi(p);
    } catch {
      setError(
        "Could not open " +
          selectedApp +
          ". Open it manually or try another UPI app.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function finishPayment(paid: boolean, utr: string) {
    const pending = data?.pending;
    if (!pending || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      if (await dispatch((d) => db.finishPayment(d, pending.id, paid, utr))) {
        if (Platform.OS === "web") clearWebCopy(demo);
        setCopyBanner("");
        if (alerts) void syncAlerts().catch(() => {});
        choose(undefined);
        setNotice(
          paid
            ? "Payment recorded · " +
                rupees(pending.amount) +
                " · Balance updated"
            : "Payment cancelled · Balances unchanged",
        );
        go(0);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function moveVirtual(amount: number, queueId?: string) {
    if (lock.current || switching.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      const success = await dispatch((d) => db.moveVirtual(d, amount, queueId));
      if (success)
        setNotice(
          rupees(amount) +
            (data?.queue.some((q) => q.id === queueId && q.kind === "DRIP")
              ? " released to Spendable"
              : " locked in Virtual Vault"),
        );
      return success;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function fundVault(amount: number, note: string) {
    if (!data) return;
    openChooser({
      flowType: "VAULT_TRANSFER",
      amount,
      note,
      payeeName: data.config.bankB_label,
      payeeUpiId: data.config.bankB_upi_id,
      category: "VAULT_TRANSFER",
    });
  }
  function pay(id: string, amount: number) {
    const q = data?.queue.find((x) => x.id === id);
    if (!q || !data || !["LOCK", "DRIP"].includes(q.kind)) return;
    if (data.config.account_mode === "SINGLE_ACCOUNT")
      return moveVirtual(amount, id);
    openChooser({
      flowType: q.kind === "LOCK" ? "CREDIT_LOCK" : "DRIP",
      amount,
      queueId: id,
      payeeName:
        q.kind === "LOCK" ? data.config.bankB_label : data.config.bankA_label,
      payeeUpiId: q.payee,
      category: "VAULT_TRANSFER",
    });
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
    syncAlerts,
    setTracking,
    importRows: async (items: Candidate[], adjust: boolean) => {
      let count = 0;
      const ok = await dispatch(async (d) => {
        count = (await postBatch(d, items, adjust, net.current)).count;
      });
      if (ok)
        setNotice(
          count +
            " transactions imported" +
            (adjust ? " · Balances updated" : " · History only"),
        );
      return ok;
    },
    resetAll,
    resolve,
    pay,
    chooser,
    copyBanner,
    choose,
    openChooser,
    handoff,
    finishPayment,
    notice,
    setNotice,
    fundVault,
    moveVirtual,
    reconcileBankA: (tracked: number, actual: number, category: SyncCategory) =>
      dispatch((d) => db.reconcileBankA(d, tracked, actual, category)),
    receiveVault: (amount: number, note: string) =>
      dispatch((d) => db.topUpVault(d, amount, note)),
    confirm,
  };
}
export type Treasury = ReturnType<typeof useTreasury> & { data: db.Data };
