import 'package:flutter_test/flutter_test.dart';
import 'package:staff_app_flutter/product.dart';

Product makeProduct({required double stock, required double minimum}) {
  return Product(
    id: '1',
    name: 'Test',
    urduTitle: '',
    barcode: '',
    category: '',
    sellingPrice: 12500,
    wholesalePrice: null,
    stockQty: stock,
    unit: 'pcs',
    minStock: minimum,
    updatedAt: '',
  );
}

void main() {
  group('product stock status', () {
    test('out of stock takes precedence over the minimum threshold', () {
      expect(makeProduct(stock: 0, minimum: 5).stockStatus, StockStatus.out);
    });

    test('stock at the minimum threshold is low', () {
      expect(makeProduct(stock: 5, minimum: 5).stockStatus, StockStatus.low);
    });

    test('stock above the minimum is in stock', () {
      expect(
        makeProduct(stock: 6, minimum: 5).stockStatus,
        StockStatus.inStock,
      );
    });
  });

  test(
    'money uses grouped rupee formatting and shows unset wholesale prices',
    () {
      expect(formatMoney(12500), 'Rs 12,500');
      expect(formatMoney(12500.5), 'Rs 12,500.50');
      expect(formatMoney(null), 'Not set');
      expect(formatMoney(0), 'Not set');
    },
  );

  test(
    'numeric stock fields accept fractional values from the products table',
    () {
      final product = Product.fromJson({
        'id': 'fractional',
        'name': 'Fractional stock',
        'urdu_title': '',
        'barcode': '',
        'category': '',
        'selling_price': 10,
        'wholesale_price': null,
        'stock_qty': 1.5,
        'unit': 'pcs',
        'min_stock': 2.5,
        'updated_at': '2026-12-12T00:00:00Z',
      });

      expect(product.stockQty, 1.5);
      expect(product.minStock, 2.5);
      expect(product.stockStatus, StockStatus.low);
      expect(formatQuantity(2), '2');
      expect(formatQuantity(1.5), '1.5');
    },
  );
}
