import type { Config } from "../types";
export function subscribe(change: (online: boolean) => void) {
  const update = () => change(navigator.onLine);
  update();
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}
export async function notifyCredit(_amount: number) {}
export async function scheduleDrip(_config: Config) {}
