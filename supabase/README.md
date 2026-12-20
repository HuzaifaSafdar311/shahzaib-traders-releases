# Supabase Setup

## 1. Create the catalog and policies

Run the existing catalog schema in the Supabase SQL editor without changing
its product policies. Then run `admin.sql` to add the authenticated-only
accounts, ledger entries, CPV, and CRV tables. The admin tables do not grant
access to `anon`.

## 2. Configure the desktop app

Set these values in the desktop `.env`:

```env
SUPABASE_URL=
SUPABASE_ANON_KEY=
```

The desktop uploads the initial local product catalog on its first successful
connection, then synchronizes product changes through its durable retry queue.
Release packaging creates an empty database seed and copies only Supabase
configuration (plus the optional local app PIN) into its bundled `.env`.

The desktop app is the only place where product names, prices, and stock
quantities are changed. Never use a service-role or secret key in the app.

Create a Supabase Auth user for the administrator. In desktop Settings, enter
the user email and password once alongside the Supabase URL and publishable
key. The password is stored only in the desktop user's `settings.json`; it is
not part of the installer or bundled configuration. The desktop signs in with
these credentials for sync.

## 3. Run the staff app

Pass the administrator email at compile/run time. The PIN is the password for
that Auth user and is entered only on the Admin screen:

```powershell
cd staff_app_flutter
flutter pub get
flutter run --dart-define=SUPABASE_URL=https://cobcmuqaqicveletalxq.supabase.co --dart-define=SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_KEY --dart-define=ADMIN_EMAIL=admin@example.com
```

Never pass a `sb_secret_` or `service_role` key. The public products catalog
remains read-only in the staff app.

## 4. Initial upload and verification

In desktop Settings > Supabase Sync, choose **Sync all data now** once to
upload the current local accounts, ledger entries, vouchers, and products.
The desktop then pushes local changes through its retry queue and pulls admin
table changes on startup, every 60 seconds, and with **Sync now**.

Test a mobile CRV and verify it appears in the desktop party ledger; edit a
desktop voucher and verify the mobile voucher/ledger updates; repeat while
offline and verify queued changes sync after reconnecting; enter a wrong PIN
five times and verify the 30-second lockout.
