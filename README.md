# Kosh

A local ledger for everyday spending and protected savings in one or two bank accounts. Built with Expo SDK 54 and TypeScript. A fresh installation has no balances, bank details or transactions.

## Start locally

Use Node 24 and npm. The test suite uses Node SQLite.

```sh
npm ci
npm test
npx tsc --noEmit
npm run build:web
npm run serve:web
```

Open [the standalone build](http://localhost:4175). Restart the server after rebuilding. Run `npm start` for Metro, `npm run android` for an Android development build or `npm run ios` on macOS with Xcode. Native installation requires the platform SDK. Use development or standalone builds for native plugins, camera access, app lock and notification testing.

## Android APK and web install

The Android package is **in.kosh.treasury**. Install dependencies with npm ci, use npx eas-cli@latest login for your authorized Expo account, then start the preview build.

```sh
npx eas-cli@latest build --platform android --profile preview
```

Install the signed APK from the completed EAS build page. Use the same signing key for updates. The development profile includes the dev client and production generates a Play Store bundle. The native Android project is generated at prebuild. Keep modules/kosh-tracker/android in Git. Check native discovery with npx expo-modules-autolinking resolve --platform android.

On Vercel, deploy the output of npm run build:web over HTTPS and use the browser's Install or Add to Home Screen action. The manifest supplies Kosh icons, colours and standalone display. Background Android integration is unavailable on the web, iOS and Expo Go.

## Ledger imports

Use **Ledger → Import SMS / Statement**. Separate pasted alerts with blank lines. Dates without a bank timestamp use the import time. Select a CSV with Date, Description/Narration/Merchant, Debit/Withdrawal and/or Credit/Deposit. Check accounts, categories and excluded duplicates before saving. SMS imports update balances. CSV rows default to history only, so enable the balance checkbox only when those transactions are absent from your current totals. Imports never queue credit locks.

## First run

1. Choose **One Account** and enter your bank name and UPI ID, or choose **Two Accounts** and enter two bank names and distinct UPI IDs you own. Expand **Opening balances · Optional** to enter today's balances. Blank amounts mean zero. You can also enter a monthly essentials baseline. New accounts start with a daily allowance of ₹0, so reminders stay paused until you configure **Drip & Rules**.
2. Use **Add Credit / Bank SMS** or **Log Spend / Debit SMS** on Home. Enter an amount directly or paste an alert. Review the parsed merchant, amount and category before saving. Exclude transfers already recorded by Kosh.
3. Adjust the proposed lock. In One Account mode, locking moves funds locally, even offline. In Two Accounts mode, offline confirmation stores the choice and a local reminder on supported devices. Reconnect to review pending transfers. A credit never causes an automatic bank debit.
4. In **Drip & Rules**, save changes to account details and the allowance. Drips fall due at 8 AM local time daily or on Mondays. The app queues one release when it next runs or resumes. Missed intervals do not accumulate. The release button requires a due item and available funds. Only Two Accounts mode requires connectivity for releases. Resolve a pending release before changing its schedule.
5. **Load Sample Demo Data** in setup or **Drip & Rules → Data Management** opens a separate sample database. Return to your own accounts from Data Management. A sample QR fills a form only.

### Virtual Vault

In **One Account** mode, enter the full bank balance and the portion to protect. For a ₹10,000 account with ₹3,000 protected, Kosh shows ₹7,000 Spendable. **Adjust** also expects the full bank balance. Kosh cannot prevent spending in other apps.

**+ Top up → Move to Vault** and credit locks move money between local balances. Scheduled releases reverse the movement. Only credit split decisions train the model. **Vault UPI** still opens a payment app. Confirm a successful payment once to deduct it from Protected and the total.

Change modes under **Drip & Rules → Your own accounts** and save. Existing ledgers default to Two Accounts. Switching preserves tracked balances without transferring money. Reconcile actual balances when switching. Review any in-progress UPI payment first. Returning to Two Accounts requires a distinct Vault UPI ID.

### Fund the Vault with two accounts

Choose **Home → + Top up → From Bank A** to review a transfer. Pick a UPI app, select your spending account there and verify the recipient. Only confirm in Kosh after checking the final status.

**Receive via QR** creates a request for Bank B. Leave the amount blank to let the sender choose it. Check Bank B for the incoming credit and confirm the amount once. A QR request alone cannot verify payment. Both funding modes leave model decisions unchanged.

### Scan a merchant QR

Open **Vault UPI → Scan QR**. Keep all four corners inside the guide. Use zoom for a small code, or try Flash if the camera supports it. Browser camera access needs HTTPS or localhost. **Upload QR Image** and the two sample merchants work without camera permission. Kosh decodes images locally. Check the payee, amount and category before approving a payment.

Rebuild existing native development clients after installing the new Expo modules. For a device check, try a dim printed code, an inverted phone screenshot and a non-payment QR. The first two should fill the form once each. The last should leave the scanner open. With app lock enabled, also test returning from the Android photo picker without a new lock prompt.

## Storage and privacy

- Android and iOS use Expo SQLite with WAL. Balance updates are part of the same transaction as the ledger posting and use integer paise.
- Web uses a bundled SQL.js runtime and commits SQLite snapshots to IndexedDB. Keep a stable HTTPS origin across redeployments. A different scheme, host, port, browser profile or device has separate data. Conflicting tab writes are rejected. Reload before editing from a different tab. Legacy preview snapshots can migrate only while their old session is available on that origin.
- No ledger sync or remote backup is provided. Browser data can be cleared or evicted. Private browsing, device loss, uninstalling the app or removing its data can destroy the ledger. An offline native app works without Metro once built. The static web page needs a network connection for a cold page load.
- **Export My Ledger (JSON)** includes the active ledger, transfer destinations, balances and model weights. Keep it private. **Reset All App Data** confirms deletion of both ledgers, pending items, model history and lock settings. It cannot remove external exports, OS-managed passkeys or bank records. Close other tabs first.
- App Lock protects startup, reload and manual Lock now. Switching apps or tabs leaves the session unlocked. No additional database encryption is applied. The web fallback for missing platform authentication is for previews. Keep the device itself secure. Notification previews can display amounts.
- Android tracking is opt-in under **Drip & Rules** in the personal ledger. Save account endings first. A suffix match takes priority over a bank name, and ambiguous alerts default to A. SMS and notification access are separate. Grant only the access you need. Kosh listens for incoming events and does not scan inbox history. Candidate text is buffered in private preferences until the SQLite transaction commits. Switching to demo suspends capture. Reset removes the queue.
- Android, your installer or device management policy may restrict SMS or notification access. On a trusted sideloaded build, check App Info and system notification access. Force-stop and manufacturer battery settings may interrupt capture. If unavailable, use Ledger import. No background payment is initiated.
- Bank A auto-credits queue a suggested split. Bank B credits and debits post to the matched account. Review amounts against bank history. Same-account alerts of the same amount and direction within two minutes are treated as duplicates, so two genuine identical purchases close together can be missed. An alert cannot prove a transfer succeeded. Confirm final status with your bank.

## Balances and model

Opening balances do not count as earnings. The save ratio is net change in vault funds divided by recorded primary income. It may be negative when spending previous savings. The model's target is displayed separately. The 30-day burn excludes transfers and identified recurring bills. The reserve uses the higher of estimated remaining costs and the prorated monthly baseline, with a learned safety margin. Feedback updates the weights locally. Confidence is a heuristic.

## Direct UPI payments

Kosh uses direct UPI intent handoffs. No payment gateway keys or payment server are required. Publish the web build over HTTPS. Essential Vault payments open the UPI chooser immediately. Non-essential payments require a 90-second wait. Authorize the payment in your UPI app and check its status before confirming in Kosh.

- Check the source account, recipient and amount before authorizing in the payment app. Even with a sample ledger, external apps can move real money. Never pay a sample recipient.
- A non-empty `mc` field selects one-tap merchant handoff. It does not prove the recipient's identity. Kosh preserves the scanned query and only fills or edits `am` when needed. Editing an amount can invalidate a QR signature.
- For personal IDs, friend QRs without `mc`, and self-transfers, select the app and choose **Copy UPI ID & Open App**. Paste the ID and enter the displayed amount in that app. If it does not open automatically, open it manually. **Try direct UPI link anyway** sends the payment details instead.
- Kosh stores one pending payment per ledger before launch and restores it after a restart. Check bank history before marking it paid or retrying. Kosh cannot independently verify settlement. Enter the optional 12-digit UTR to help prevent duplicate records.
- Build a fresh Android APK for app home launches. The config plugin adds six package declarations under `<queries>` so the native launcher can look up the selected app. The chooser lists supported apps without scanning installations. Browser and iOS launches depend on installed apps and OS settings.

See [the audit report](AUDIT.md) for verification and outstanding device checks.
