import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'products_screen.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  const url = String.fromEnvironment('SUPABASE_URL');
  const anonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  String? configurationError;
  final missing = <String>[];
  if (url.trim().isEmpty) missing.add('SUPABASE_URL');
  if (anonKey.trim().isEmpty) missing.add('SUPABASE_ANON_KEY');

  if (missing.isNotEmpty) {
    configurationError =
        'Missing ${missing.join(' and ')}. Pass both values with --dart-define.';
  } else {
    final parsedUrl = Uri.tryParse(url.trim());
    if (parsedUrl == null ||
        (parsedUrl.scheme != 'https' && parsedUrl.scheme != 'http') ||
        parsedUrl.host.isEmpty) {
      configurationError = 'SUPABASE_URL must be a valid HTTP or HTTPS URL.';
    } else {
      await Supabase.initialize(
        url: url.trim(),
        publishableKey: anonKey.trim(),
        authOptions: const FlutterAuthClientOptions(
          autoRefreshToken: false,
          detectSessionInUri: false,
          persistSession: false,
        ),
      );
    }
  }

  runApp(StaffApp(configurationError: configurationError));
}

class StaffApp extends StatelessWidget {
  const StaffApp({super.key, this.configurationError});

  final String? configurationError;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Shahzaib Traders Staff',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(Brightness.light),
      darkTheme: buildAppTheme(Brightness.dark),
      themeMode: ThemeMode.system,
      home: configurationError == null
          ? const ProductsScreen()
          : _ConfigurationErrorScreen(message: configurationError!),
    );
  }
}

class _ConfigurationErrorScreen extends StatelessWidget {
  const _ConfigurationErrorScreen({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.xl),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.settings_ethernet, color: colors.danger, size: 32),
                const SizedBox(height: AppSpacing.md),
                Text(
                  'Supabase is not configured',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: colors.text,
                    fontSize: AppTypography.section,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  message,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: colors.textSecondary,
                    fontSize: AppTypography.body,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
