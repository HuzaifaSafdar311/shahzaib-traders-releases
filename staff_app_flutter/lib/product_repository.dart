import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'product.dart';

const int productPageSize = 20;
const _productColumns =
    'id,name,urdu_title,barcode,category,selling_price,wholesale_price,'
    'stock_qty,unit,min_stock,updated_at';
const _catalogCacheKey = 'catalog_cache_v1';

String normalizeSearchTerm(String term) {
  return term
      .replaceAll(RegExp(r'[^\p{L}\p{N}\s-]', unicode: true), ' ')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
}

class ProductPage {
  const ProductPage({
    required this.scannedProducts,
    required this.nextOffset,
    required this.hasMore,
  });

  final List<Product> scannedProducts;
  final int nextOffset;
  final bool hasMore;
}

class SavedCatalog {
  const SavedCatalog({
    required this.products,
    required this.nextOffset,
    required this.lastUpdatedAt,
  });

  final List<Product> products;
  final int nextOffset;
  final DateTime? lastUpdatedAt;
}

class ProductRepository {
  ProductRepository({SupabaseClient? client})
    : _client = client ?? Supabase.instance.client;

  final SupabaseClient _client;

  Future<List<Product>> _fetchProducts({
    required String searchTerm,
    required int offset,
  }) async {
    if (offset < 0) {
      throw RangeError.value(offset, 'offset', 'Cannot be negative.');
    }

    final normalizedTerm = normalizeSearchTerm(searchTerm);
    final baseQuery = _client.from('products').select(_productColumns);
    final filteredQuery = normalizedTerm.isEmpty
        ? baseQuery
        : baseQuery.or(
            'name.ilike.%$normalizedTerm%,'
            'urdu_title.ilike.%$normalizedTerm%,'
            'barcode.ilike.%$normalizedTerm%',
          );
    final rows = await filteredQuery
        .order('name', ascending: true)
        .range(offset, offset + productPageSize - 1);

    return rows.map((row) => Product.fromJson(row)).toList(growable: false);
  }

  Future<ProductPage> fetchPage({
    required String searchTerm,
    required ProductFilter filter,
    required int offset,
  }) async {
    var nextOffset = offset;
    var hasMore = true;
    final scanned = <Product>[];
    var matchedCount = 0;

    while (matchedCount < productPageSize && hasMore) {
      final batch = await _fetchProducts(
        searchTerm: searchTerm,
        offset: nextOffset,
      );
      scanned.addAll(batch);
      nextOffset += batch.length;
      matchedCount += batch
          .where((product) => product.matchesFilter(filter))
          .length;
      hasMore = batch.length == productPageSize;
      if (batch.isEmpty || filter == ProductFilter.all) break;
    }

    return ProductPage(
      scannedProducts: scanned,
      nextOffset: nextOffset,
      hasMore: hasMore,
    );
  }

  Future<Product?> getProductById(String id) async {
    final row = await _client
        .from('products')
        .select(_productColumns)
        .eq('id', id)
        .maybeSingle();
    if (row == null) return null;
    return Product.fromJson(row);
  }

  Future<SavedCatalog?> readSavedCatalog() async {
    final preferences = await SharedPreferences.getInstance();
    final raw = preferences.getString(_catalogCacheKey);
    if (raw == null) return null;

    final decoded = jsonDecode(raw);
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('Saved catalog has an invalid format.');
    }

    final productData = decoded['products'];
    if (productData is! List) {
      throw const FormatException('Saved catalog products are invalid.');
    }

    final products = productData
        .map((item) {
          if (item is! Map) {
            throw const FormatException(
              'A saved product has an invalid format.',
            );
          }
          return Product.fromJson(Map<String, dynamic>.from(item));
        })
        .toList(growable: false);

    final rawOffset = decoded['nextOffset'];
    final rawUpdated = decoded['lastUpdatedAt'];
    return SavedCatalog(
      products: products,
      nextOffset: rawOffset is int ? rawOffset : products.length,
      lastUpdatedAt: rawUpdated is String
          ? DateTime.tryParse(rawUpdated)
          : null,
    );
  }

  Future<void> saveCatalog({
    required List<Product> products,
    required int nextOffset,
    required DateTime lastUpdatedAt,
  }) async {
    final preferences = await SharedPreferences.getInstance();
    final value = jsonEncode({
      'products': products.map((product) => product.toJson()).toList(),
      'nextOffset': nextOffset,
      'lastUpdatedAt': lastUpdatedAt.toIso8601String(),
    });
    await preferences.setString(_catalogCacheKey, value);
  }
}
