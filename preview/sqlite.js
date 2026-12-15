let ready;
export async function openDatabaseAsync(name) {
  ready ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/sql-asm.js";
    script.onload = () => window.initSqlJs().then(resolve, reject);
    script.onerror = () => reject(Error("Unable to load SQLite"));
    document.head.appendChild(script);
  });
  const SQL = await ready;
  const key = "kosh-preview:" + name;
  const legacy = sessionStorage.getItem(key);
  const store = await require("../src/db/browserStore").openBrowserStore(
    SQL,
    name,
    legacy,
  );
  if (legacy) {
    await store.withTransactionAsync(async () => {});
    sessionStorage.removeItem(key);
  }
  return store;
}
