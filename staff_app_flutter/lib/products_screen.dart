import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';

import 'app_widgets.dart';
import 'admin_section.dart';
import 'product.dart';
import 'product_detail_screen.dart';
import 'product_repository.dart';
import 'theme.dart';

class ProductsScreen extends StatefulWidget {
  const ProductsScreen({super.key});

  @override
  State<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends State<ProductsScreen> {
  final _repository = ProductRepository();
  final _searchController = TextEditingController();

  StreamSubscription<List<ConnectivityResult>>? _connectivitySubscription;
  Timer? _searchDebounce;
  List<Product> _products = [];
  ProductFilter _filter = ProductFilter.all;
  String _debouncedSearch = '';
  String? _error;
  String? _storageWarning;
  DateTime? _lastUpdatedAt;
  int _nextOffset = 0;
  int _requestId = 0;
  bool _isOffline = false;
  bool _isLoading = true;
  bool _isLoadingMore = false;
  bool _isRefreshing = false;
  bool _hasMore = true;

  @override
  void initState() {
    super.initState();
    unawaited(_initialize());
  }

  Future<void> _initialize() async {
    try {
      _setConnectivity(await Connectivity().checkConnectivity());
      _connectivitySubscription = Connectivity().onConnectivityChanged.listen(
        _onConnectivityChanged,
        onError: (Object error) {
          if (!mounted) return;
          setState(() => _error = 'Connectivity status failed: $error');
        },
      );
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Could not check network status: $error');
      }
    }

    await _restoreCache();
    if (!mounted) return;
    if (_isOffline) {
      setState(() => _isLoading = false);
      if (_products.isEmpty) {
        setState(() => _error = 'No saved catalog is available while offline.');
      }
      return;
    }
    await _loadPage(reset: true);
  }

  Future<void> _restoreCache() async {
    try {
      final saved = await _repository.readSavedCatalog();
      if (saved == null || !mounted) return;
      setState(() {
        _products = saved.products;
        _nextOffset = saved.nextOffset;
        _lastUpdatedAt = saved.lastUpdatedAt;
        _hasMore = saved.products.length >= productPageSize;
      });
    } catch (error) {
      if (mounted) {
        setState(
          () => _storageWarning = 'Saved catalog could not be read: $error',
        );
      }
    }
  }

  void _setConnectivity(List<ConnectivityResult> results) {
    if (!mounted) return;
    final wasOffline = _isOffline;
    final isOffline =
        results.isEmpty || results.contains(ConnectivityResult.none);
    setState(() => _isOffline = isOffline);
    if (wasOffline && !isOffline) unawaited(_loadPage(reset: true));
  }

  void _onConnectivityChanged(List<ConnectivityResult> results) {
    _setConnectivity(results);
  }

  void _onSearchChanged(String value) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 300), () {
      if (!mounted) return;
      setState(() => _debouncedSearch = normalizeSearchTerm(value));
      unawaited(_loadPage(reset: true));
    });
  }

  void _selectFilter(ProductFilter filter) {
    if (_filter == filter) return;
    setState(() => _filter = filter);
    unawaited(_loadPage(reset: true));
  }

  Future<void> _loadPage({required bool reset, bool refreshing = false}) async {
    if (!mounted) return;
    if (_isOffline) {
      if (reset && _products.isEmpty) {
        setState(() {
          _isLoading = false;
          _isRefreshing = false;
          _error = 'No saved catalog is available while offline.';
        });
      }
      return;
    }
    if (!reset && (_isLoadingMore || !_hasMore)) return;

    final requestId = ++_requestId;
    setState(() {
      _error = null;
      _isLoading = reset && _products.isEmpty;
      _isLoadingMore = !reset;
      _isRefreshing = refreshing;
      if (reset) {
        _isLoadingMore = false;
      }
    });

    try {
      final page = await _repository.fetchPage(
        searchTerm: _debouncedSearch,
        filter: _filter,
        offset: reset ? 0 : _nextOffset,
      );
      if (!mounted || requestId != _requestId) return;

      final products = reset ? <Product>[] : List<Product>.of(_products);
      final existingIds = products.map((product) => product.id).toSet();
      for (final product in page.scannedProducts) {
        if (existingIds.add(product.id)) products.add(product);
      }
      final updatedAt = DateTime.now();
      setState(() {
        _products = products;
        _nextOffset = page.nextOffset;
        _hasMore = page.hasMore;
        _lastUpdatedAt = updatedAt;
        _storageWarning = null;
      });

      try {
        await _repository.saveCatalog(
          products: products,
          nextOffset: page.nextOffset,
          lastUpdatedAt: updatedAt,
        );
      } catch (error) {
        if (mounted && requestId == _requestId) {
          setState(
            () => _storageWarning = 'Could not save an offline copy: $error',
          );
        }
      }
    } catch (error) {
      if (mounted && requestId == _requestId) {
        setState(() => _error = error.toString());
      }
    } finally {
      if (mounted && requestId == _requestId) {
        setState(() {
          _isLoading = false;
          _isLoadingMore = false;
          _isRefreshing = false;
        });
      }
    }
  }

  Future<void> _refresh() => _loadPage(reset: true, refreshing: true);

  List<Product> get _visibleProducts {
    return _products
        .where(
          (product) =>
              product.matchesSearch(_debouncedSearch) &&
              product.matchesFilter(_filter),
        )
        .toList(growable: false);
  }

  void _openProduct(Product product) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            ProductDetailScreen(productId: product.id, initialProduct: product),
      ),
    );
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _connectivitySubscription?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);
    final visibleProducts = _visibleProducts;

    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            if (_isOffline) const OfflineBanner(),
            _buildHeader(context, colors, visibleProducts.length),
            if (_storageWarning != null)
              _buildNotice(colors, _storageWarning!, isError: true),
            if (_error != null && visibleProducts.isNotEmpty)
              _buildNotice(
                colors,
                'Showing saved products. Refresh failed: $_error',
                isError: true,
                onRetry: _refresh,
              ),
            Expanded(child: _buildBody(colors, visibleProducts)),
          ],
        ),
      ),
    );
  }

  Widget _buildHeader(BuildContext context, AppColors colors, int count) {
    return Container(
      color: colors.background,
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Products',
                      style: TextStyle(
                        color: colors.text,
                        fontSize: AppTypography.title,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Stock and prices',
                      style: TextStyle(
                        color: colors.textSecondary,
                        fontSize: AppTypography.caption,
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(
                width: 48,
                height: 48,
                child: IconButton(
                  tooltip: 'Refresh products',
                  onPressed: _isRefreshing ? null : _refresh,
                  style: IconButton.styleFrom(
                    backgroundColor: colors.surface,
                    foregroundColor: colors.accent,
                    side: BorderSide(color: colors.border),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                  ),
                  icon: const Icon(Icons.refresh),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              OutlinedButton.icon(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const AdminPinScreen(),
                    ),
                  );
                },
                icon: const Icon(Icons.admin_panel_settings_outlined, size: 18),
                label: const Text('Admin'),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          Container(
            constraints: const BoxConstraints(minHeight: 48),
            decoration: BoxDecoration(
              color: colors.surface,
              border: Border.all(color: colors.border),
              borderRadius: BorderRadius.circular(AppRadius.md),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(
              children: [
                Icon(Icons.search, size: 20, color: colors.textMuted),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: TextField(
                    controller: _searchController,
                    onChanged: _onSearchChanged,
                    textInputAction: TextInputAction.search,
                    style: TextStyle(
                      color: colors.text,
                      fontSize: AppTypography.body,
                    ),
                    decoration: InputDecoration(
                      hintText: 'Search name, Urdu title or barcode',
                      hintStyle: TextStyle(color: colors.textMuted),
                      border: InputBorder.none,
                      isDense: true,
                    ),
                  ),
                ),
                if (_searchController.text.isNotEmpty)
                  IconButton(
                    tooltip: 'Clear search',
                    onPressed: () {
                      _searchController.clear();
                      _onSearchChanged('');
                    },
                    icon: Icon(Icons.close, color: colors.textMuted),
                  ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: Text(
                  formatLastUpdated(_lastUpdatedAt),
                  style: TextStyle(
                    color: colors.textMuted,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
              Text(
                '$count shown',
                style: TextStyle(
                  color: colors.textSecondary,
                  fontSize: AppTypography.caption,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                _filterChip(colors, ProductFilter.all, 'All'),
                _filterChip(colors, ProductFilter.inStock, 'In stock'),
                _filterChip(colors, ProductFilter.low, 'Low'),
                _filterChip(colors, ProductFilter.out, 'Out'),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _filterChip(AppColors colors, ProductFilter filter, String label) {
    final active = _filter == filter;
    return Padding(
      padding: const EdgeInsets.only(right: AppSpacing.sm),
      child: ChoiceChip(
        label: Text(label),
        selected: active,
        onSelected: (_) => _selectFilter(filter),
        showCheckmark: false,
        labelStyle: TextStyle(
          color: active ? colors.onAccent : colors.textSecondary,
          fontSize: AppTypography.caption,
          fontWeight: FontWeight.w700,
        ),
        selectedColor: colors.accent,
        backgroundColor: colors.surface,
        side: BorderSide(color: active ? colors.accent : colors.border),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
        materialTapTargetSize: MaterialTapTargetSize.padded,
      ),
    );
  }

  Widget _buildNotice(
    AppColors colors,
    String message, {
    bool isError = false,
    VoidCallback? onRetry,
  }) {
    return Container(
      width: double.infinity,
      color: isError ? colors.dangerSoft : colors.warningSoft,
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.sm,
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                color: isError ? colors.danger : colors.warning,
                fontSize: AppTypography.caption,
              ),
            ),
          ),
          if (onRetry != null)
            TextButton(
              onPressed: onRetry,
              child: Text('Retry', style: TextStyle(color: colors.danger)),
            ),
        ],
      ),
    );
  }

  Widget _buildBody(AppColors colors, List<Product> visibleProducts) {
    if (_isLoading && visibleProducts.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.lg,
          AppSpacing.md,
          AppSpacing.lg,
          AppSpacing.xxl,
        ),
        children: const [ProductSkeletonList()],
      );
    }

    if (_error != null && visibleProducts.isEmpty) {
      return ErrorState(
        message: _error!,
        onRetry: () => _loadPage(reset: true),
      );
    }

    if (visibleProducts.isEmpty) {
      final hasSearch = _debouncedSearch.isNotEmpty;
      return EmptyState(
        title: hasSearch ? 'No products found' : 'No products in this filter',
        description: hasSearch
            ? 'Try a different name, Urdu title or barcode.'
            : 'Change the filter or refresh the catalog.',
        actionLabel: hasSearch ? 'Clear search' : 'Refresh',
        onAction: hasSearch
            ? () {
                _searchController.clear();
                setState(() => _debouncedSearch = '');
                unawaited(_loadPage(reset: true));
              }
            : _refresh,
      );
    }

    return RefreshIndicator(
      color: colors.accent,
      onRefresh: _refresh,
      child: NotificationListener<ScrollNotification>(
        onNotification: (notification) {
          if (notification.metrics.extentAfter < 300 &&
              !_isLoadingMore &&
              !_isLoading &&
              _hasMore) {
            unawaited(_loadPage(reset: false));
          }
          return false;
        },
        child: ListView.builder(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.md,
            AppSpacing.lg,
            AppSpacing.xxl,
          ),
          itemCount: visibleProducts.length + (_isLoadingMore ? 1 : 0),
          itemBuilder: (context, index) {
            if (index >= visibleProducts.length) {
              return const Padding(
                padding: EdgeInsets.only(top: AppSpacing.md),
                child: ProductSkeletonList(count: 2),
              );
            }
            return Padding(
              padding: EdgeInsets.only(
                bottom: index == visibleProducts.length - 1 ? 0 : AppSpacing.sm,
              ),
              child: _ProductRow(
                product: visibleProducts[index],
                onTap: () => _openProduct(visibleProducts[index]),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _ProductRow extends StatelessWidget {
  const _ProductRow({required this.product, required this.onTap});

  final Product product;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);

    return Material(
      color: colors.surface,
      borderRadius: BorderRadius.circular(AppRadius.lg),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        child: Container(
          constraints: const BoxConstraints(minHeight: 112),
          decoration: BoxDecoration(
            border: Border.all(color: colors.border),
            borderRadius: BorderRadius.circular(AppRadius.lg),
          ),
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Text(
                            product.name,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: colors.text,
                              fontSize: AppTypography.body,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        Icon(
                          Icons.chevron_right,
                          size: 20,
                          color: colors.textMuted,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      product.category.isNotEmpty
                          ? product.category
                          : product.barcode.isNotEmpty
                          ? product.barcode
                          : 'No category',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: colors.textMuted,
                        fontSize: AppTypography.caption,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    StockBadge(product: product),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              SizedBox(
                width: 132,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      'Retail',
                      style: TextStyle(
                        color: colors.textMuted,
                        fontSize: AppTypography.label,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      formatMoney(product.sellingPrice),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: colors.text,
                        fontSize: AppTypography.body,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'Wholesale',
                      style: TextStyle(
                        color: colors.textMuted,
                        fontSize: AppTypography.label,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      formatMoney(product.wholesalePrice),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: colors.textSecondary,
                        fontSize: AppTypography.caption,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
