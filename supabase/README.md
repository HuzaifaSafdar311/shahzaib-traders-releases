# Supabase Setup

## 1. Create the schema and policies

Run the existing catalog schema, then run `admin.sql` and
`accounts-ledger-realtime.sql` in the Supabase SQL editor, in that order. The
last migration requires the existing `sales`, `purchases`, `sales_returns`,
and transaction-item tables. It adds transaction concurrency metadata, role-
restricted reads, converts legacy numeric `deleted` flags to booleans, adds
atomic account/voucher/transaction RPCs, and configures Realtime publication.

Create Supabase Auth users for the authorized staff. Set each user's trusted
`app_metadata.role` to `admin` or `staff`; the mobile and desktop clients do
not grant themselves roles. Do not put a service-role or `sb_secret_` key in
either client.

## 2. Configure the desktop app

Set these values in the desktop `.env` or configure them in desktop Settings:

```env
SUPABASE_URL=https://paewqurpcmumnbvcalwa.supabase.co
SUPABASE_ANON_KEY=<project publishable key>
```

In desktop Settings, enter the Auth user's email and password. The password is
stored in the desktop user's `settings.json`; it is not bundled with the app.
The desktop signs in with that user and uses the atomic RPCs for accounts,
vouchers, and transaction changes. Realtime refreshes the local SQLite data and
renderer views; the 60-second pull/retry queue remains as a fallback.

## 3. Configure and run the Flutter app

The app reads the project URL, publishable key, and administrator email from
build-time defines. Use the same project and an Auth user's email:

```powershell
cd staff_app_flutter
flutter pub get
flutter run --dart-define=SUPABASE_URL=https://paewqurpcmumnbvcalwa.supabase.co --dart-define=SUPABASE_ANON_KEY=<project-publishable-key> --dart-define=ADMIN_EMAIL=<admin-email>
```

The six-digit PIN is that Auth user's password. Flutter caches account,
ledger, voucher, and transaction reads locally, queues offline writes, and
replays them after connectivity returns. Account, voucher, and transaction
changes use the shared atomic RPCs and the app subscribes to Realtime.

## 4. Initial upload and verification

In desktop Settings > Supabase Sync, choose **Sync all data now** to upload
the current local catalog and accounts. Verify a CRV/CPV, account, and
transaction change in both clients; test voucher creation from both clients at
the same time; then disconnect the mobile client, queue a change, and reconnect
to verify it is reconciled. The SQL migration must be applied to the configured
project before either client can use the shared accounts screens.
