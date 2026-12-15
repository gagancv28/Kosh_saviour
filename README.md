# Kosh

A local ledger for everyday spending and a separate savings account. Built with Expo SDK 54 and TypeScript. A fresh installation has no balances, bank details or transactions.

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

## First run

1. Enter two bank names and two distinct UPI IDs you own. Expand **Opening balances · Optional** to enter today's balances. Blank amounts mean zero. You can also enter a monthly essentials baseline. New accounts start with a daily allowance of ₹0, so reminders stay paused until you configure **Drip & Rules**.
2. Use **Add Credit / Bank SMS** or **Log Spend / Debit SMS** on Home. Enter an amount directly or paste an alert. Review the parsed merchant, amount and category before saving. Exclude transfers already recorded by Kosh.
3. Adjust the proposed lock. Offline confirmation stores the choice and a local reminder on supported devices. Reconnect to review pending transfers. A credit never causes an automatic bank debit.
4. In **Drip & Rules**, save changes to account details and the allowance. Drips fall due at 8 AM local time daily or on Mondays. The app queues one release when it next runs or resumes. Missed intervals do not accumulate. The release button requires a due item, available funds and connectivity. Resolve a pending release before changing its schedule.
5. **Load Sample Demo Data** in setup or **Drip & Rules → Data Management** opens a separate sample database. Return to your own accounts from Data Management. A sample QR fills a form only.

### Fund the Vault

Choose **Home → + Top up → From Bank A** to review a transfer to your own Vault UPI ID. Online personal accounts on mobile launch UPI. Verify success in your bank app before confirming in Kosh. A pending review survives a restart. Desktop, demo and offline transfers use a clearly marked simulation. Confirming that simulation moves the amount between your two local balances. Turning off ledger logging skips the history entry.

**Receive via QR** creates a request for Bank B. Leave the amount blank to let the sender choose it. Check Bank B for the incoming credit and confirm the amount once. A QR request alone cannot verify payment. Both funding modes leave model decisions unchanged.

### Scan a merchant QR

Open **Vault UPI → Scan QR**. Keep all four corners inside the guide. Use zoom for a small code, or try Flash if the camera supports it. Browser camera access needs HTTPS or localhost. **Upload QR Image** and the two sample merchants work without camera permission. Kosh decodes images locally. Check the payee, amount and category before approving a payment.

Rebuild existing native development clients after installing the new Expo modules. For a device check, try a dim printed code, an inverted phone screenshot and a non-payment QR. The first two should fill the form once each. The last should leave the scanner open. With app lock enabled, also test returning from the Android photo picker and unlocking Kosh.

## Storage and privacy

- Android and iOS use Expo SQLite with WAL. Balance updates are part of the same transaction as the ledger posting and use integer paise.
- Web uses a bundled SQL.js runtime and commits SQLite snapshots to IndexedDB. Keep a stable HTTPS origin across redeployments. A different scheme, host, port, browser profile or device has separate data. Conflicting tab writes are rejected. Reload before editing from a different tab. Legacy preview snapshots can migrate only while their old session is available on that origin.
- No ledger sync or remote backup is provided. Browser data can be cleared or evicted. Private browsing, device loss, uninstalling the app or removing its data can destroy the ledger. An offline native app works without Metro once built. The static web page needs a network connection for a cold page load.
- **Export My Ledger (JSON)** includes the active ledger, transfer destinations, balances and model weights. Keep it private. **Reset All App Data** confirms deletion of both ledgers, pending items, model history and lock settings. It cannot remove external exports, OS-managed passkeys or bank records. Close other tabs first.
- App Lock is a local screen gate. No additional database encryption is applied. The web fallback for missing platform authentication is for previews and cannot authorize a vault payment. Keep the device itself secure. Notification previews can display amounts.
- Android notification access is optional. Use a trusted package and your primary account suffix. The native listener temporarily buffers matching credit notifications in private preferences. The app processes them on resume and during foreground checks. Revoke access in system settings to disable the listener. iOS and web support manual entry. Alert wording and duplicate notifications can cause errors. Reconcile the ledger with bank statements.

## Balances and model

Opening balances do not count as earnings. The save ratio is net change in vault funds divided by recorded primary income. It may be negative when spending previous savings. The model's target is displayed separately. The 30-day burn excludes transfers and identified recurring bills. The reserve uses the higher of estimated remaining costs and the prorated monthly baseline, with a learned safety margin. Feedback updates the weights locally. Confidence is a heuristic.

Self-transfers are user-confirmed. Choose the correct funding account in your UPI app. Desktop users complete transfers separately. Confirm a posting only after verifying settlement in bank history. If interrupted, check the bank before retrying. The app cannot freeze funds, control account selection or verify a bank transfer independently.

## Vault checkout and deployment

**Vault UPI uses Razorpay test mode only.** A successful test payment updates the selected local ledger. It does not settle funds to the scanned VPA. The local simulator only posts to sample accounts. Essential purchases use device authentication or a browser platform passkey. Non-essential payments wait 90 seconds. Changing details restarts the timer. QR classification is heuristic.

- Publish the `dist` directory built by `npm run build:web`. Vercel and Netlify configuration and test function handlers are included. Use HTTPS for cameras and passkeys. Static-only hosting requires a separate checkout API.
- To enable test checkout set **server-only** `KOSH_TEST_SECRET` and `KOSH_TEST_KEY_ID` on the function host. Set the matching public test ID in `EXPO_PUBLIC_RAZORPAY_KEY_ID` before building. Without it, or while offline, Vault UPI offers a local sandbox confirmation. Never put secrets in client variables or commit credential files.
- Web uses same-origin `/api/razorpay` by default. For native builds set `EXPO_PUBLIC_RAZORPAY_SERVER` to your HTTPS API base including that path. The development loopback default requires a local server and Android USB port reversal on a physical device. For a Windows-only local test server, build with `npm run build:test-preview` and run `.\preview\start-test.ps1 -CsvPath <private-two-column-test-credential-file>` from PowerShell. This serves port 4174 on loopback.
- The gateway receives the amount in paise and the public test ID. Checkout also receives the account label and merchant name or UPI ID for its description. Verification uses the original order and Razorpay signature. Serverless handlers additionally authenticate the order amount and expiry across instances. A unique reference index prevents duplicate ledger debits. Failed or cancelled payments do not produce a receipt. Check the test dashboard after interruptions. Order reconciliation is manual.
- Before exposing test endpoints publicly, restrict access and rate-limit at the hosting edge. Use separate production signing identities for store builds. This repository includes no live-money Razorpay processing.

See [the audit report](AUDIT.md) for verification and outstanding device checks.
