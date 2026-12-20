enum StockStatus { inStock, low, out }

enum ProductFilter { all, inStock, low, out }

class Product {
  const Product({
    required this.id,
    required this.name,
    required this.urduTitle,
    required this.barcode,
    required this.category,
    required this.sellingPrice,
    required this.wholesalePrice,
    required this.stockQty,
    required this.unit,
    required this.minStock,
    required this.updatedAt,
  });

  final String id;
  final String name;
  final String urduTitle;
  final String barcode;
  final String category;
  final double sellingPrice;
  final double? wholesalePrice;
  final double stockQty;
  final String unit;
  final double minStock;
  final String updatedAt;

  StockStatus get stockStatus {
    if (stockQty <= 0) return StockStatus.out;
    if (stockQty <= minStock) return StockStatus.low;
    return StockStatus.inStock;
  }

  factory Product.fromJson(Map<String, dynamic> json) {
    return Product(
      id: _stringField(json, 'id'),
      name: _stringField(json, 'name'),
      urduTitle: _stringField(json, 'urdu_title'),
      barcode: _stringField(json, 'barcode'),
      category: _stringField(json, 'category'),
      sellingPrice: _doubleField(json, 'selling_price'),
      wholesalePrice: json['wholesale_price'] == null
          ? null
          : _doubleField(json, 'wholesale_price'),
      stockQty: _doubleField(json, 'stock_qty'),
      unit: _stringField(json, 'unit'),
      minStock: _doubleField(json, 'min_stock'),
      updatedAt: _stringField(json, 'updated_at'),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'urdu_title': urduTitle,
    'barcode': barcode,
    'category': category,
    'selling_price': sellingPrice,
    'wholesale_price': wholesalePrice,
    'stock_qty': stockQty,
    'unit': unit,
    'min_stock': minStock,
    'updated_at': updatedAt,
  };

  bool matchesSearch(String term) {
    if (term.isEmpty) return true;
    final needle = term.toLowerCase();
    return name.toLowerCase().contains(needle) ||
        urduTitle.toLowerCase().contains(needle) ||
        barcode.toLowerCase().contains(needle);
  }

  bool matchesFilter(ProductFilter filter) {
    return filter == ProductFilter.all ||
        (filter == ProductFilter.inStock &&
            stockStatus == StockStatus.inStock) ||
        (filter == ProductFilter.low && stockStatus == StockStatus.low) ||
        (filter == ProductFilter.out && stockStatus == StockStatus.out);
  }
}

String _stringField(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value == null) return '';
  return value.toString();
}

double _doubleField(Map<String, dynamic> json, String field) {
  final value = json[field];
  if (value is num) return value.toDouble();
  throw FormatException('$field must be a number.');
}

String formatMoney(double? value) {
  if (value == null || value <= 0) return 'Not set';

  final parts = value.toStringAsFixed(2).split('.');
  final groupedInteger = parts.first.replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => ',',
  );
  final fraction = parts[1] == '00' ? '' : '.${parts[1]}';
  return 'Rs $groupedInteger$fraction';
}

String formatQuantity(double value) {
  return value == value.roundToDouble() ? value.toInt().toString() : value.toString();
}

String formatUpdatedTime(String value) {
  final date = DateTime.tryParse(value)?.toLocal();
  if (date == null) return 'Not available';

  final hour = date.hour % 12 == 0 ? 12 : date.hour % 12;
  final minute = date.minute.toString().padLeft(2, '0');
  final period = date.hour < 12 ? 'AM' : 'PM';
  return '${date.day} ${_months[date.month - 1]} ${date.year}, '
      '$hour:$minute $period';
}

String formatLastUpdated(DateTime? value) {
  if (value == null) return 'Updating catalog';

  final date = value.toLocal();
  final hour = date.hour % 12 == 0 ? 12 : date.hour % 12;
  final minute = date.minute.toString().padLeft(2, '0');
  final period = date.hour < 12 ? 'AM' : 'PM';
  return 'Last updated $hour:$minute $period';
}

const _months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
