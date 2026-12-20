import 'package:material_ui/material_ui.dart';

class AppSpacing {
  static const xs = 4.0;
  static const sm = 8.0;
  static const md = 12.0;
  static const lg = 16.0;
  static const xl = 24.0;
  static const xxl = 32.0;
}

class AppRadius {
  static const sm = 8.0;
  static const md = 10.0;
  static const lg = 12.0;
}

class AppTypography {
  static const title = 28.0;
  static const section = 20.0;
  static const body = 16.0;
  static const caption = 13.0;
  static const label = 12.0;
}

class AppColors {
  const AppColors({
    required this.background,
    required this.surface,
    required this.surfaceMuted,
    required this.text,
    required this.textSecondary,
    required this.textMuted,
    required this.border,
    required this.accent,
    required this.accentPressed,
    required this.accentSoft,
    required this.onAccent,
    required this.danger,
    required this.dangerSoft,
    required this.warning,
    required this.warningSoft,
    required this.success,
    required this.successSoft,
    required this.overlay,
  });

  final Color background;
  final Color surface;
  final Color surfaceMuted;
  final Color text;
  final Color textSecondary;
  final Color textMuted;
  final Color border;
  final Color accent;
  final Color accentPressed;
  final Color accentSoft;
  final Color onAccent;
  final Color danger;
  final Color dangerSoft;
  final Color warning;
  final Color warningSoft;
  final Color success;
  final Color successSoft;
  final Color overlay;

  static const light = AppColors(
    background: Color(0xFFF7F6F2),
    surface: Color(0xFFFFFFFF),
    surfaceMuted: Color(0xFFF1F2EF),
    text: Color(0xFF171916),
    textSecondary: Color(0xFF5D625D),
    textMuted: Color(0xFF777D77),
    border: Color(0xFFD9DDD8),
    accent: Color(0xFF155F45),
    accentPressed: Color(0xFF0F4C37),
    accentSoft: Color(0xFFE7F1EC),
    onAccent: Color(0xFFFFFFFF),
    danger: Color(0xFFB42318),
    dangerSoft: Color(0xFFFDECEA),
    warning: Color(0xFF9A6700),
    warningSoft: Color(0xFFFFF3D6),
    success: Color(0xFF16794B),
    successSoft: Color(0xFFE7F5ED),
    overlay: Color(0x73171916),
  );

  static const dark = AppColors(
    background: Color(0xFF111411),
    surface: Color(0xFF181C18),
    surfaceMuted: Color(0xFF202620),
    text: Color(0xFFF4F6F3),
    textSecondary: Color(0xFFBCC3BC),
    textMuted: Color(0xFF909890),
    border: Color(0xFF343B34),
    accent: Color(0xFF55B98B),
    accentPressed: Color(0xFF71C99D),
    accentSoft: Color(0xFF173427),
    onAccent: Color(0xFF0B1E15),
    danger: Color(0xFFF97066),
    dangerSoft: Color(0xFF3A201F),
    warning: Color(0xFFF2C66D),
    warningSoft: Color(0xFF382D18),
    success: Color(0xFF72C69A),
    successSoft: Color(0xFF173427),
    overlay: Color(0x9E000000),
  );

  static AppColors of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : light;
}

ThemeData buildAppTheme(Brightness brightness) {
  final colors = brightness == Brightness.dark
      ? AppColors.dark
      : AppColors.light;
  final colorScheme = ColorScheme(
    brightness: brightness,
    primary: colors.accent,
    onPrimary: colors.onAccent,
    secondary: colors.accent,
    onSecondary: colors.onAccent,
    error: colors.danger,
    onError: colors.onAccent,
    surface: colors.surface,
    onSurface: colors.text,
  );

  return ThemeData(
    brightness: brightness,
    useMaterial3: true,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: colors.background,
    dividerColor: colors.border,
    appBarTheme: AppBarTheme(
      backgroundColor: colors.background,
      foregroundColor: colors.text,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      titleTextStyle: TextStyle(
        color: colors.text,
        fontSize: 20,
        fontWeight: FontWeight.w700,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: colors.surface,
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.md,
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: BorderSide(color: colors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: BorderSide(color: colors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        borderSide: BorderSide(color: colors.accent, width: 1.5),
      ),
    ),
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: colors.accent,
      selectionColor: colors.accent.withValues(alpha: 0.25),
      selectionHandleColor: colors.accent,
    ),
  );
}
