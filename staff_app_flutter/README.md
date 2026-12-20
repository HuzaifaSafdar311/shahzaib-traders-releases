# Shahzaib Traders Staff

Android-first Flutter app with a public read-only product catalog and a
PIN-protected, authenticated admin section for ledgers and cash vouchers.

## Configure

Copy the example file and fill in the project URL and publishable key locally.
`dart_defines.json` is ignored by Git; do not commit it.

```powershell
Copy-Item dart_defines.example.json dart_defines.json
```

## Run

Using `dart_defines.json`:

```powershell
flutter run --dart-define-from-file=dart_defines.json
```

Or pass both values directly:

```powershell
flutter run --dart-define=SUPABASE_URL=https://cobcmuqaqicveletalxq.supabase.co --dart-define=SUPABASE_ANON_KEY=your-publishable-key --dart-define=ADMIN_EMAIL=admin@example.com
```

Run `supabase/admin.sql` after the existing catalog schema and create the admin
user in Supabase Auth. The Admin PIN is that user's password; it is not stored
by the app. Admin access locks for 30 seconds after five failed attempts,
signs out after five minutes idle, and signs out when the app is backgrounded.
Products remain public and read-only. Product pages contain 20 matching rows,
and the most recently loaded catalog is cached locally for offline viewing.

## Release APK

```powershell
flutter build apk --release --split-per-abi --obfuscate --split-debug-info=build/symbols --dart-define-from-file=dart_defines.json
```

Or pass both values directly:

```powershell
flutter build apk --release --split-per-abi --obfuscate --split-debug-info=build/symbols --dart-define=SUPABASE_URL=https://your-project.supabase.co --dart-define=SUPABASE_ANON_KEY=your-publishable-key
```

The ARM64 APK is created at
`build\app\outputs\flutter-apk\app-arm64-v8a-release.apk`.

The generated release build currently uses Flutter's debug signing config.
Configure a release keystore in `android/app/build.gradle.kts` before Play
Store distribution.
