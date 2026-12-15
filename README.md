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

Choose **Home → + Top up → From Bank A** to review a transfer. Web uses Razorpay Test Checkout for manual transfers and savings locks. Both always record successful test transfers in the local ledger. Copy the Vault UPI ID to use it separately in your payment app. On native devices, online personal accounts launch UPI. Verify success in your bank app before confirming in Kosh. Native demo and offline transfers use a local simulation.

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

Native UPI transfers are user-confirmed. Choose the correct funding account and check bank history before confirming. Kosh cannot verify bank settlement.

## Vault checkout and deployment

**Razorpay Test Checkout only updates the local ledger.** No money is sent to a merchant or a personal UPI ID. The web confirmation replaces passkey authentication for Vault payments. Native essential purchases still require device authentication. Non-essential purchases wait 90 seconds.

- Set the public test ID in `EXPO_PUBLIC_RAZORPAY_KEY_ID` before building. Never include a secret in a client build. Publish the `dist` directory from `npm run build:web` over HTTPS.
- Vault purchases offer the local sandbox offline or without a test ID. The sandbox only posts to sample accounts. Web transfers between accounts require online checkout and a test ID.
- The client accepts a non-empty payment ID from the test callback. A unique ledger index prevents duplicate posting. Cancellation leaves balances unchanged. The app does not call the legacy order or signature endpoints.
- A client callback can be forged. Keep this flow restricted to test data. [Razorpay documents](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps) that payments without orders cannot be captured. Real payments require server-created orders, signature verification and settlement reconciliation.

See [the audit report](AUDIT.md) for verification and outstanding device checks.
