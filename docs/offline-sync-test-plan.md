# Offline-first sync test plan

## Preconditions

- Apply `supabase/setup.sql`.
- Run the desktop app with its Supabase URL and publishable key configured.
- Confirm the desktop database contains at least one product.
- Confirm the mobile app is open on the Products screen.

## Desktop offline mode

1. Disconnect the desktop computer from the internet.
2. Create or edit a product, including stock, selling price, and wholesale price.
3. Confirm the local product list updates immediately.
4. Confirm the desktop status shows `Offline` or `Pending`.
5. Confirm the outbox contains one row for the product and `synced = 0`.
6. Confirm the mobile app does not receive an update while offline.

Expected result: the desktop remains usable and no error popup appears.

## Reconnect and automatic sync

1. Reconnect the desktop computer to the internet.
2. Wait for the connectivity check or the next five-minute sync cycle.
3. Confirm the outbox row is removed.
4. Confirm the local product has `synced = 1`.
5. Confirm the desktop status changes to `Synced`.
6. Confirm the mobile product updates in place without reopening the screen.

Expected result: the queued change uploads once and the mobile UI updates automatically.

## Failed sync and retry

1. Disconnect the internet or temporarily use an invalid Supabase key.
2. Change a product locally.
3. Confirm the change remains in the outbox.
4. Restore connectivity or fix the key.
5. Confirm the retry uses increasing delays and eventually succeeds.
6. Confirm the final `last_error` is cleared and the row is removed.

Expected result: no desktop crash, no blocking popup, and no duplicate cloud row.

## Mobile realtime, polling, and foreground

1. Open the mobile app and confirm the initial catalog loads.
2. Change a product in the desktop app and sync it.
3. Confirm the mobile row changes without pull-to-refresh or screen reload.
4. Leave the app in the background, change a product, and return to the app.
5. Confirm the app refetches on foreground.
6. Wait five minutes without a realtime event.
7. Confirm the app performs a fallback poll.
8. Confirm the `Last synced` timestamp updates after each successful refresh.

Expected result: the mobile app remains current automatically.

## Duplicate/retry safety

1. Trigger the same outbox item multiple times.
2. Confirm Supabase contains one row for the product ID.
3. Confirm repeated retries do not create duplicate products.

Expected result: upsert-by-ID is idempotent.
