# Functional audit

## Checked

- TypeScript in strict mode, automated tests, web export, Android project generation and JS bundle exports for Android and iOS.
- Standalone browser build on an isolated origin. Verified first-time setup, zero balances, a pasted credit, a monthly baseline, split feedback, manual recurring expense, daily ledger entries and debit filtering. Closed the tab and reopened it. The balance, bank names, decision count and entries persisted.
- Verified a scan sample with insufficient funds blocked payment. Changed an account label and schedule, observed the save confirmation, triggered a JSON download, cancelled a reset, then reset only the disposable audit ledger. Setup returned after reload.
- Automated coverage includes balance changes, insufficient funds, date boundaries, rejected QR inputs, cooldown at the final millisecond, pending UPI recovery, cancellation, unique UTR posting, offline queue recovery, stale browser writers, preference migration and reset. Browser storage tests exercise the real SQL.js adapter with an in-memory IndexedDB implementation.

## Remaining release checks

- Test fresh signed builds and upgrades on physical Android and iOS devices. Exercise camera permissions, real QR scanning, passcode fallback, backgrounding, notification denial, airplane mode, reconnection, file sharing and external UPI app return.
- On HTTPS and native builds, verify direct UPI handoff, fallback copy, pending payment restoration, cancellation and exactly one ledger posting after confirmation.
- Test storage quota errors and device-specific backup policies. A local ledger cannot guarantee persistence after OS deletion or eviction. Check mobile layouts with screen readers and increased text size.
