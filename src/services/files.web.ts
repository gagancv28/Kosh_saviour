export async function downloadLedger(json: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  link.href = url;
  link.download = "Kosh-" + Date.now() + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function clearLocalExtras() {
  localStorage.removeItem("kosh-device-credential");
  for (const name of ["preferences.db", "kosh.db", "kosh-demo.db"])
    sessionStorage.removeItem("kosh-preview:" + name);
}
