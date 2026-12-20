import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';

import 'app_widgets.dart';
import 'product.dart';
import 'product_repository.dart';
import 'theme.dart';

class ProductDetailScreen extends StatefulWidget {
  const ProductDetailScreen({
    super.key,
    required this.productId,
    this.initialProduct,
  });

  final String productId;
  final Product? initialProduct;

  @override
  State<ProductDetailScreen> createState() => _ProductDetailScreenState();
}

class _ProductDetailScreenState extends State<ProductDetailScreen> {
  final _repository = ProductRepository();
  StreamSubscription<List<ConnectivityResult>>? _connectivitySubscription;
  late Product? _product = widget.initialProduct;
  String? _error;
  bool _isOffline = false;
  bool _isLoading = true;

  @override
  void initState() {
    super.initState();
    _isLoading = _product == null;
    unawaited(_initialize());
  }

  Future<void> _initialize() async {
    try {
      _setConnectivity(await Connectivity().checkConnectivity());
      _connectivitySubscription = Connectivity().onConnectivityChanged.listen(
        _setConnectivity,
        onError: (Object error) {
          if (mounted) {
            setState(() => _error = 'Connectivity status failed: $error');
          }
        },
      );
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Could not check network status: $error');
      }
    }

    if (!mounted) return;
    if (_isOffline) {
      setState(() {
        _isLoading = false;
        if (_product == null) {
          _error = 'This product is not available in the saved catalog.';
        }
      });
    } else {
      await _loadProduct();
    }
  }

  void _setConnectivity(List<ConnectivityResult> results) {
    if (!mounted) return;
    final wasOffline = _isOffline;
    final isOffline =
        results.isEmpty || results.contains(ConnectivityResult.none);
    setState(() => _isOffline = isOffline);
    if (wasOffline && !isOffline) unawaited(_loadProduct());
  }

  Future<void> _loadProduct() async {
    setState(() {
      _error = null;
      _isLoading = _product == null;
    });
    try {
      final product = await _repository.getProductById(widget.productId);
      if (!mounted) return;
      if (product == null) {
        throw StateError('This product is no longer available.');
      }
      setState(() {
        _product = product;
        _error = null;
      });
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  void dispose() {
    _connectivitySubscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);

    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            if (_isOffline) const OfflineBanner(),
            _buildHeader(colors),
            if (_error != null && _product != null)
              Container(
                width: double.infinity,
                color: colors.dangerSoft,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.lg,
                  vertical: AppSpacing.sm,
                ),
                child: Text(
                  'Showing saved details. Refresh failed: $_error',
                  style: TextStyle(
                    color: colors.danger,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
            Expanded(child: _buildBody(colors)),
          ],
        ),
      ),
    );
  }

  Widget _buildHeader(AppColors colors) {
    return Container(
      height: 60,
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: colors.border)),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 48,
            height: 48,
            child: IconButton(
              tooltip: 'Go back',
              onPressed: () => Navigator.of(context).maybePop(),
              style: IconButton.styleFrom(
                backgroundColor: colors.surface,
                foregroundColor: colors.text,
                side: BorderSide(color: colors.border),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
              ),
              icon: const Icon(Icons.arrow_back),
            ),
          ),
          Expanded(
            child: Text(
              'Product details',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: colors.text,
                fontSize: AppTypography.body,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(width: 48),
        ],
      ),
    );
  }

  Widget _buildBody(AppColors colors) {
    final product = _product;
    if (product == null && _isLoading) {
      return Center(child: CircularProgressIndicator(color: colors.accent));
    }
    if (product == null && _error != null) {
      return ErrorState(
        title: 'Could not load this product',
        message: _error!,
        onRetry: _loadProduct,
      );
    }
    if (product == null) {
      return ErrorState(
        title: 'Could not load this product',
        message: 'No product data is available.',
        onRetry: _loadProduct,
      );
    }

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.xl,
        AppSpacing.lg,
        AppSpacing.xxl,
      ),
      children: [
        Text(
          product.name,
          style: TextStyle(
            color: colors.text,
            fontSize: AppTypography.title,
            fontWeight: FontWeight.w700,
          ),
        ),
        if (product.urduTitle.isNotEmpty) ...[
          const SizedBox(height: AppSpacing.sm),
          Directionality(
            textDirection: TextDirection.rtl,
            child: Text(
              product.urduTitle,
              textAlign: TextAlign.right,
              style: TextStyle(
                color: colors.textSecondary,
                fontSize: AppTypography.section,
              ),
            ),
          ),
        ],
        const SizedBox(height: AppSpacing.lg),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: StockBadge(product: product),
        ),
        const SizedBox(height: AppSpacing.xl),
        Text(
          'Prices and stock',
          style: TextStyle(
            color: colors.text,
            fontSize: AppTypography.section,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        _buildPriceAndStockCard(colors, product),
        const SizedBox(height: AppSpacing.xl),
        Text(
          'Product information',
          style: TextStyle(
            color: colors.text,
            fontSize: AppTypography.section,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        _buildInformationCard(colors, product),
      ],
    );
  }

  Widget _buildPriceAndStockCard(AppColors colors, Product product) {
    return Container(
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(color: colors.border),
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: _infoColumn(
                  colors,
                  'Retail',
                  formatMoney(product.sellingPrice),
                ),
              ),
              _verticalDivider(colors),
              Expanded(
                child: _infoColumn(
                  colors,
                  'Wholesale',
                  formatMoney(product.wholesalePrice),
                ),
              ),
            ],
          ),
          Divider(height: 1, color: colors.border),
          Row(
            children: [
              Expanded(
                child: _infoColumn(
                  colors,
                  'Stock',
                  '${formatQuantity(product.stockQty)} ${product.unit}',
                ),
              ),
              _verticalDivider(colors),
              Expanded(
                child: _infoColumn(
                  colors,
                  'Minimum',
                  '${formatQuantity(product.minStock)} ${product.unit}',
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _verticalDivider(AppColors colors) {
    return Container(
      width: 1,
      height: 64,
      color: colors.border,
      margin: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
    );
  }

  Widget _infoColumn(AppColors colors, String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              color: colors.textSecondary,
              fontSize: AppTypography.caption,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            value,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: colors.text,
              fontSize: AppTypography.section,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInformationCard(AppColors colors, Product product) {
    return Container(
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(color: colors.border),
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
      child: Column(
        children: [
          _detailRow(
            colors,
            'Barcode',
            product.barcode.isEmpty ? 'Not set' : product.barcode,
          ),
          _detailRow(
            colors,
            'Category',
            product.category.isEmpty ? 'Not set' : product.category,
          ),
          _detailRow(
            colors,
            'Updated',
            formatUpdatedTime(product.updatedAt),
            isLast: true,
          ),
        ],
      ),
    );
  }

  Widget _detailRow(
    AppColors colors,
    String label,
    String value, {
    bool isLast = false,
  }) {
    return Container(
      constraints: const BoxConstraints(minHeight: 64),
      width: double.infinity,
      decoration: BoxDecoration(
        border: isLast
            ? null
            : Border(bottom: BorderSide(color: colors.border)),
      ),
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              color: colors.textSecondary,
              fontSize: AppTypography.caption,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            value,
            style: TextStyle(
              color: colors.text,
              fontSize: AppTypography.body,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
