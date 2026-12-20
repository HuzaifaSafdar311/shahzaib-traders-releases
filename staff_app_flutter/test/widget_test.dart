import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staff_app_flutter/admin_section.dart';

void main() {
  testWidgets('admin PIN screen presents a six-digit numeric keypad', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: AdminPinScreen()));

    expect(find.text('Enter your 6-digit PIN'), findsOneWidget);
    for (var digit = 0; digit <= 9; digit++) {
      expect(find.text('$digit'), findsOneWidget);
    }
  });
}
