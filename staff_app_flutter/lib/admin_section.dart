import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'admin_data_repository.dart';
import 'theme.dart';

class AdminPinScreen extends StatefulWidget {
  const AdminPinScreen({super.key});

  @override
  State<AdminPinScreen> createState() => _AdminPinScreenState();
}

class _AdminPinScreenState extends State<AdminPinScreen> {
  static const _adminEmail = String.fromEnvironment('ADMIN_EMAIL');
  static const _pinLength = 6;

  final _pinController = TextEditingController();
  int _failedAttempts = 0;
  DateTime? _lockedUntil;
  bool _isSigningIn = false;
  String? _error;

  @override
  void dispose() {
    _pinController.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    final now = DateTime.now();
    if (_lockedUntil != null && now.isBefore(_lockedUntil!)) {
      setState(() {
        _error =
            'Too many failed attempts. Try again in ${_lockedUntil!.difference(now).inSeconds + 1} seconds.';
      });
      return;
    }

    final pin = _pinController.text.trim();
    if (pin.length != _pinLength || int.tryParse(pin) == null) {
      setState(() => _error = 'Enter your six-digit admin PIN.');
      return;
    }
    if (_adminEmail.trim().isEmpty) {
      setState(() => _error = 'Admin login is not configured for this build.');
      return;
    }

    setState(() {
      _isSigningIn = true;
      _error = null;
    });

    try {
      await Supabase.instance.client.auth.signInWithPassword(
        email: _adminEmail.trim(),
        password: pin,
      );
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(builder: (_) => const AdminPanel()),
      );
    } on AuthException {
      _failedAttempts++;
      _pinController.clear();
      if (_failedAttempts >= 5) {
        _lockedUntil = DateTime.now().add(const Duration(minutes: 1));
        _failedAttempts = 0;
      }
      if (mounted) setState(() => _error = 'Incorrect PIN. Please try again.');
    } catch (error) {
      if (mounted) setState(() => _error = 'Sign-in failed: $error');
    } finally {
      if (mounted) setState(() => _isSigningIn = false);
    }
  }

  void _appendPin(String digit) {
    if (_pinController.text.length >= _pinLength) return;
    setState(() {
      _pinController.text += digit;
      _pinController.selection = TextSelection.collapsed(
        offset: _pinController.text.length,
      );
      _error = null;
    });
  }

  void _removePinDigit() {
    if (_pinController.text.isEmpty) return;
    setState(() {
      _pinController.text = _pinController.text.substring(
        0,
        _pinController.text.length - 1,
      );
      _pinController.selection = TextSelection.collapsed(
        offset: _pinController.text.length,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Admin sign in')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                color: colors.surface,
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  side: BorderSide(color: colors.border),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 60,
                        height: 60,
                        decoration: BoxDecoration(
                          color: colors.accentSoft,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.admin_panel_settings_outlined,
                          color: colors.accent,
                          size: 30,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.lg),
                      Text(
                        'Welcome back',
                        style: TextStyle(
                          color: colors.text,
                          fontSize: 24,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        _adminEmail.isEmpty
                            ? 'Enter your admin PIN to continue'
                            : 'Sign in as $_adminEmail',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: colors.textSecondary,
                          fontSize: AppTypography.body,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xl),
                      TextField(
                        controller: _pinController,
                        keyboardType: TextInputType.number,
                        obscureText: true,
                        maxLength: _pinLength,
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 20, letterSpacing: 8),
                        decoration: const InputDecoration(
                          labelText: 'Enter your 6-digit PIN',
                          counterText: '',
                        ),
                        onSubmitted: (_) => _signIn(),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Wrap(
                        alignment: WrapAlignment.center,
                        spacing: AppSpacing.sm,
                        runSpacing: AppSpacing.sm,
                        children: [
                          for (var digit = 1; digit <= 9; digit++)
                            _keypadButton(
                              label: '$digit',
                              onPressed: () => _appendPin('$digit'),
                            ),
                          _keypadButton(
                            label: 'Clear',
                            onPressed: () => setState(_pinController.clear),
                          ),
                          _keypadButton(
                            label: '0',
                            onPressed: () => _appendPin('0'),
                          ),
                          _keypadButton(
                            label: 'Delete',
                            onPressed: _removePinDigit,
                          ),
                        ],
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: AppSpacing.lg),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: colors.dangerSoft,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                          ),
                          child: Text(
                            _error!,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: colors.danger,
                              fontSize: AppTypography.caption,
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: AppSpacing.xl),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: _isSigningIn ? null : _signIn,
                          child: _isSigningIn
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Text('Sign in'),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        'Your PIN is your Supabase admin password.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: colors.textMuted,
                          fontSize: AppTypography.caption,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _keypadButton({
    required String label,
    required VoidCallback onPressed,
  }) => SizedBox(
    width: 92,
    height: 54,
    child: FilledButton.tonal(
      onPressed: _isSigningIn ? null : onPressed,
      style: FilledButton.styleFrom(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: label.length == 1 ? 20 : AppTypography.caption,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
  );
}

class AdminPanel extends StatefulWidget {
  const AdminPanel({super.key});

  @override
  State<AdminPanel> createState() => _AdminPanelState();
}

class _AdminPanelState extends State<AdminPanel>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  static const _tables = [
    'accounts',
    'ledger_entries',
    'cpv',
    'crv',
    'sales',
    'purchases',
    'sales_returns',
  ];

  late final AdminDataRepository _repository;
  late final TabController _tabController;
  StreamSubscription<List<ConnectivityResult>>? _connectivitySubscription;
  RealtimeChannel? _realtimeChannel;
  Timer? _refreshTimer;
  Timer? _fallbackRefreshTimer;
  Timer? _realtimeReconnectTimer;
  Timer? _inactivityTimer;
  AdminDataSnapshot? _snapshot;
  bool _loading = true;
  bool _snapshotLoadInProgress = false;
  bool _realtimeConnected = false;
  String? _error;
  final _accountSearchController = TextEditingController();
  final _transactionSearchController = TextEditingController();
  String _accountSearch = '';
  String _transactionSearch = '';
  String _partyFilter = 'All';
  String _transactionFilter = 'All';
  String? _selectedAccountId;
  DateTime? _fromDate;
  DateTime? _toDate;

  SupabaseClient get _client => Supabase.instance.client;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _repository = AdminDataRepository(_client);
    _tabController = TabController(length: 4, vsync: this)
      ..addListener(_onTabChanged);
    _resetInactivityTimer();
    unawaited(_initialize());
  }

  Future<void> _initialize() async {
    try {
      await _repository.initialize();
      final cached = await _repository.readCachedSnapshot();
      if (mounted && cached != null) setState(() => _snapshot = cached);
      if (_repository.isOnline) {
        await _load();
        _subscribeRealtime();
        _startFallbackRefresh();
      } else {
        _stopFallbackRefresh();
        setState(() {
          _loading = false;
          if (_snapshot == null) {
            _error = 'No saved account data is available while offline.';
          }
        });
      }
      _connectivitySubscription = Connectivity().onConnectivityChanged.listen(
        _onConnectivityChanged,
        onError: (Object error) {
          if (mounted) setState(() => _error = 'Network status failed: $error');
        },
      );
    } catch (error) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = error.toString();
        });
      }
    }
  }

  Future<void> _onConnectivityChanged(List<ConnectivityResult> results) async {
    try {
      await _repository.updateConnectivity(results);
      if (!mounted) return;
      if (_repository.isOnline) {
        await _load();
        _subscribeRealtime();
        _startFallbackRefresh();
      } else {
        _stopFallbackRefresh();
        _realtimeReconnectTimer?.cancel();
        _realtimeReconnectTimer = null;
        final cached = await _repository.readCachedSnapshot();
        setState(() {
          _snapshot = cached ?? _snapshot;
          _loading = false;
          _realtimeConnected = false;
          _error = _snapshot == null
              ? 'No saved account data is available while offline.'
              : null;
        });
        _removeRealtime();
      }
    } catch (error) {
      if (mounted) setState(() => _error = 'Sync failed: $error');
    }
  }

  Future<void> _load({bool showLoading = false}) async {
    if (_snapshotLoadInProgress) return;
    _snapshotLoadInProgress = true;
    if (showLoading && mounted) setState(() => _loading = true);
    try {
      final snapshot = await _repository.loadSnapshot();
      if (!mounted) return;
      setState(() {
        _snapshot = snapshot;
        _loading = false;
        _error = _repository.syncError;
        _selectedAccountId ??= snapshot.accounts.isEmpty
            ? null
            : _text(snapshot.accounts.first, 'id');
        if (_selectedAccountId != null &&
            !snapshot.accounts.any(
              (account) => _text(account, 'id') == _selectedAccountId,
            )) {
          _selectedAccountId = snapshot.accounts.isEmpty
              ? null
              : _text(snapshot.accounts.first, 'id');
        }
      });
    } catch (error) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = error.toString();
        });
      }
    } finally {
      _snapshotLoadInProgress = false;
    }
  }

  void _startFallbackRefresh() {
    _fallbackRefreshTimer?.cancel();
    _fallbackRefreshTimer = Timer.periodic(const Duration(seconds: 60), (_) {
      if (mounted && _repository.isOnline) unawaited(_load());
    });
  }

  void _stopFallbackRefresh() {
    _fallbackRefreshTimer?.cancel();
    _fallbackRefreshTimer = null;
  }

  Future<void> _refreshData() async {
    try {
      await _repository.updateConnectivity(
        await Connectivity().checkConnectivity(),
      );
      if (_repository.isOnline) {
        _subscribeRealtime();
        _startFallbackRefresh();
      } else {
        _stopFallbackRefresh();
      }
      await _load(showLoading: true);
    } catch (error) {
      if (mounted) setState(() => _error = 'Refresh failed: $error');
    }
  }

  void _subscribeRealtime() {
    if (!_repository.isOnline || _realtimeChannel != null) return;
    final userId = _client.auth.currentUser?.id ?? 'staff';
    var channel = _client.channel('accounts-ledger-mobile-$userId');
    for (final table in _tables) {
      channel = channel.onPostgresChanges(
        event: PostgresChangeEvent.all,
        schema: 'public',
        table: table,
        callback: (_) => _scheduleRealtimeRefresh(),
      );
    }
    _realtimeChannel = channel;
    channel.subscribe((status, error) {
      if (!mounted) return;
      setState(() {
        _realtimeConnected = status == RealtimeSubscribeStatus.subscribed;
        if (error != null) _error = 'Realtime subscription failed: $error';
      });
      if (status != RealtimeSubscribeStatus.subscribed &&
          _repository.isOnline) {
        _scheduleRealtimeReconnect();
      } else if (status == RealtimeSubscribeStatus.subscribed) {
        _realtimeReconnectTimer?.cancel();
        _realtimeReconnectTimer = null;
        _scheduleRealtimeRefresh();
      }
    });
  }

  void _scheduleRealtimeReconnect() {
    if (_realtimeReconnectTimer?.isActive ?? false) return;
    _realtimeReconnectTimer = Timer(const Duration(seconds: 5), () {
      _realtimeReconnectTimer = null;
      if (!mounted || !_repository.isOnline) return;
      _removeRealtime();
      _subscribeRealtime();
    });
  }

  void _scheduleRealtimeRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer(const Duration(milliseconds: 350), () {
      unawaited(_load());
    });
  }

  void _removeRealtime() {
    final channel = _realtimeChannel;
    _realtimeChannel = null;
    _realtimeConnected = false;
    if (channel != null) unawaited(_client.removeChannel(channel));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _repository.isOnline) {
      unawaited(_refreshData());
    }
  }

  void _onTabChanged() {
    if (mounted) setState(() {});
  }

  void _resetInactivityTimer() {
    _inactivityTimer?.cancel();
    _inactivityTimer = Timer(const Duration(minutes: 5), _signOut);
  }

  Future<void> _signOut() async {
    _inactivityTimer?.cancel();
    await _client.auth.signOut();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute<void>(builder: (_) => const AdminPinScreen()),
      (_) => false,
    );
  }

  Future<void> _runMutation(Future<MutationOutcome> Function() mutation) async {
    try {
      final result = await mutation();
      if (!mounted) return;
      await _load();
      if (!mounted) return;
      final message = result.queued
          ? 'Saved on this device. It will sync when online.'
          : 'Changes saved.';
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(message)));
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('Save failed: $error')));
      }
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tabController
      ..removeListener(_onTabChanged)
      ..dispose();
    _accountSearchController.dispose();
    _transactionSearchController.dispose();
    _connectivitySubscription?.cancel();
    _refreshTimer?.cancel();
    _stopFallbackRefresh();
    _realtimeReconnectTimer?.cancel();
    _inactivityTimer?.cancel();
    _removeRealtime();
    super.dispose();
  }

  AdminDataSnapshot get _data =>
      _snapshot ??
      const AdminDataSnapshot(
        accounts: [],
        ledgerEntries: [],
        vouchers: [],
        sales: [],
        purchases: [],
        returns: [],
      );

  String get _syncLabel {
    if (!_repository.isOnline) return 'Offline';
    if (_repository.pendingCount > 0) {
      return 'Pending ${_repository.pendingCount}';
    }
    return _realtimeConnected ? 'Synced' : 'Connecting';
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      onPointerDown: (_) => _resetInactivityTimer(),
      onPointerMove: (_) => _resetInactivityTimer(),
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Accounts & Ledger'),
          actions: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Center(
                child: Chip(
                  avatar: Icon(
                    !_repository.isOnline
                        ? Icons.cloud_off
                        : _repository.pendingCount > 0
                        ? Icons.sync
                        : _realtimeConnected
                        ? Icons.cloud_done
                        : Icons.cloud_sync,
                    size: 16,
                  ),
                  label: Text(_syncLabel),
                  visualDensity: VisualDensity.compact,
                ),
              ),
            ),
            IconButton(
              tooltip: 'Refresh account data',
              onPressed: _loading ? null : _refreshData,
              icon: const Icon(Icons.refresh),
            ),
            PopupMenuButton<String>(
              tooltip: 'More options',
              onSelected: (action) {
                if (action == 'sign_out') _signOut();
              },
              itemBuilder: (_) => const [
                PopupMenuItem(
                  value: 'sign_out',
                  child: ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.logout),
                    title: Text('Sign out'),
                  ),
                ),
              ],
            ),
          ],
          bottom: TabBar(
            controller: _tabController,
            isScrollable: true,
            tabs: const [
              Tab(icon: Icon(Icons.people_outline), text: 'Accounts'),
              Tab(icon: Icon(Icons.receipt_long), text: 'Ledger'),
              Tab(icon: Icon(Icons.payments_outlined), text: 'Vouchers'),
              Tab(icon: Icon(Icons.history), text: 'Transactions'),
            ],
          ),
        ),
        body: Column(
          children: [
            if (_error != null)
              MaterialBanner(
                content: Text('Could not load or sync account data.\n$_error'),
                leading: const Icon(Icons.error_outline),
                actions: [
                  TextButton(
                    onPressed: _refreshData,
                    child: const Text('Retry'),
                  ),
                  TextButton(
                    onPressed: () => setState(() => _error = null),
                    child: const Text('Close'),
                  ),
                ],
              ),
            Expanded(
              child: _loading && _snapshot == null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const CircularProgressIndicator(),
                          const SizedBox(height: AppSpacing.lg),
                          Text(
                            'Loading your account data…',
                            style: TextStyle(
                              color: AppColors.of(context).textSecondary,
                            ),
                          ),
                        ],
                      ),
                    )
                  : TabBarView(
                      controller: _tabController,
                      children: [
                        _buildAccountsTab(),
                        _buildLedgerTab(),
                        _buildVouchersTab(),
                        _buildTransactionsTab(),
                      ],
                    ),
            ),
          ],
        ),
        floatingActionButton: _buildActionButton(),
      ),
    );
  }

  Widget? _buildActionButton() {
    if (_tabController.index == 0) {
      return FloatingActionButton.extended(
        onPressed: () => _editAccount(),
        icon: const Icon(Icons.person_add_alt_1),
        label: const Text('Add account'),
      );
    }
    if (_tabController.index == 2) {
      return FloatingActionButton.extended(
        onPressed: () => _chooseVoucherType(),
        icon: const Icon(Icons.add),
        label: const Text('New voucher'),
      );
    }
    return null;
  }

  Widget _buildAccountsTab() {
    final accounts =
        _data.accounts.where((account) {
          final isSupplier = _isSupplier(account);
          if (_partyFilter == 'Customer' && isSupplier) return false;
          if (_partyFilter == 'Supplier' && !isSupplier) return false;
          final query = _accountSearch.trim().toLowerCase();
          if (query.isEmpty) return true;
          return [
            _text(account, 'name'),
            _text(account, 'phone'),
            _text(account, 'area_name', 'areaName'),
            _text(account, 'city'),
          ].any((value) => value.toLowerCase().contains(query));
        }).toList()..sort(
          (a, b) => _text(
            a,
            'name',
          ).toLowerCase().compareTo(_text(b, 'name').toLowerCase()),
        );

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.md,
            AppSpacing.lg,
            AppSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _accountSearchController,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  labelText: 'Search accounts',
                  hintText: 'Name, phone or area',
                  suffixIcon: _accountSearch.isEmpty
                      ? null
                      : IconButton(
                          tooltip: 'Clear search',
                          onPressed: () {
                            _accountSearchController.clear();
                            setState(() => _accountSearch = '');
                          },
                          icon: const Icon(Icons.close),
                        ),
                ),
                onChanged: (value) => setState(() => _accountSearch = value),
              ),
              const SizedBox(height: AppSpacing.sm),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final filter in const ['All', 'Customer', 'Supplier'])
                      Padding(
                        padding: const EdgeInsets.only(right: AppSpacing.sm),
                        child: ChoiceChip(
                          label: Text(filter),
                          selected: _partyFilter == filter,
                          showCheckmark: false,
                          onSelected: (_) =>
                              setState(() => _partyFilter = filter),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xs),
                child: Text(
                  '${accounts.length} ${accounts.length == 1 ? 'account' : 'accounts'}',
                  style: TextStyle(
                    color: AppColors.of(context).textSecondary,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: accounts.isEmpty
              ? _empty(
                  _accountSearch.isEmpty
                      ? 'No accounts yet. Add an account to start tracking its balance and ledger.'
                      : 'No accounts match your search. Try another name, phone number, or area.',
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.xs,
                    AppSpacing.md,
                    88,
                  ),
                  itemCount: accounts.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(height: AppSpacing.sm),
                  itemBuilder: (context, index) {
                    final account = accounts[index];
                    final supplier = _isSupplier(account);
                    return Card(
                      color: AppColors.of(context).surface,
                      elevation: 0,
                      margin: EdgeInsets.zero,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        side: BorderSide(color: AppColors.of(context).border),
                      ),
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.xs,
                        ),
                        leading: CircleAvatar(
                          backgroundColor: supplier
                              ? AppColors.of(context).warningSoft
                              : AppColors.of(context).accentSoft,
                          foregroundColor: supplier
                              ? AppColors.of(context).warning
                              : AppColors.of(context).accent,
                          child: Icon(
                            supplier ? Icons.local_shipping : Icons.person,
                          ),
                        ),
                        title: Text(
                          _text(account, 'name', null, 'Unnamed'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: AppSpacing.xs),
                          child: Text(
                            [
                              supplier ? 'Supplier' : 'Customer',
                              _text(account, 'phone'),
                              _text(account, 'area_name', 'areaName'),
                            ].where((value) => value.isNotEmpty).join(' · '),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        trailing: SizedBox(
                          width: 132,
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      'BALANCE',
                                      style: TextStyle(
                                        color: AppColors.of(context).textMuted,
                                        fontSize: 10,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      _money(
                                        _number(account['current_balance']),
                                      ),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              PopupMenuButton<String>(
                                tooltip: 'Account actions',
                                onSelected: (action) {
                                  if (action == 'edit') _editAccount(account);
                                  if (action == 'delete') {
                                    _deleteAccount(account);
                                  }
                                },
                                itemBuilder: (_) => const [
                                  PopupMenuItem(
                                    value: 'edit',
                                    child: Text('Edit details'),
                                  ),
                                  PopupMenuItem(
                                    value: 'delete',
                                    child: Text('Archive account'),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        onTap: () {
                          setState(
                            () => _selectedAccountId = _text(account, 'id'),
                          );
                          _tabController.animateTo(1);
                        },
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildLedgerTab() {
    final accounts = _data.accounts;
    final account = _firstOrNull(
      accounts.where((row) => _text(row, 'id') == _selectedAccountId),
    );
    if (account == null) return _empty('Select or create an account first.');

    final entries =
        _data.ledgerEntries
            .where(
              (entry) =>
                  _text(entry, 'account_id', 'accountId') ==
                  _text(account, 'id'),
            )
            .toList()
          ..sort(_compareLedger);
    var running = _number(account['opening_balance']);
    final visible = <({Map<String, dynamic> entry, double balance})>[];
    for (final entry in entries) {
      final date = _parseDate(entry, 'entry_date', 'entryDate');
      final delta = _ledgerDelta(entry, account);
      if (_fromDate != null && date.isBefore(_day(_fromDate!))) {
        running += delta;
        continue;
      }
      if (_toDate != null && date.isAfter(_dayEnd(_toDate!))) continue;
      running += delta;
      visible.add((entry: entry, balance: running));
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.md,
            AppSpacing.lg,
            AppSpacing.sm,
          ),
          child: DropdownButtonFormField<String>(
            initialValue: _selectedAccountId,
            decoration: const InputDecoration(
              labelText: 'Choose account',
              prefixIcon: Icon(Icons.person_outline),
            ),
            items: accounts
                .map(
                  (row) => DropdownMenuItem(
                    value: _text(row, 'id'),
                    child: Text(_text(row, 'name', null, 'Unnamed')),
                  ),
                )
                .toList(),
            onChanged: (value) => setState(() => _selectedAccountId = value),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
          child: Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.sm,
            children: [
              OutlinedButton.icon(
                icon: const Icon(Icons.date_range),
                label: Text(
                  _fromDate == null ? 'Start date' : _shortDate(_fromDate!),
                ),
                onPressed: () => _pickDate(isFrom: true),
              ),
              OutlinedButton.icon(
                icon: const Icon(Icons.event),
                label: Text(
                  _toDate == null ? 'End date' : _shortDate(_toDate!),
                ),
                onPressed: () => _pickDate(isFrom: false),
              ),
              if (_fromDate != null || _toDate != null)
                TextButton.icon(
                  onPressed: () => setState(() {
                    _fromDate = null;
                    _toDate = null;
                  }),
                  icon: const Icon(Icons.clear),
                  label: const Text('Clear dates'),
                ),
            ],
          ),
        ),
        Card(
          color: AppColors.of(context).surface,
          elevation: 0,
          margin: const EdgeInsets.all(AppSpacing.lg),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
            side: BorderSide(color: AppColors.of(context).border),
          ),
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Opening balance',
                        style: TextStyle(
                          color: AppColors.of(context).textSecondary,
                          fontSize: AppTypography.caption,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        _money(
                          running -
                              visible.fold<double>(
                                0,
                                (sum, row) =>
                                    sum + _ledgerDelta(row.entry, account),
                              ),
                        ),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ),
                Container(
                  width: 1,
                  height: 40,
                  color: AppColors.of(context).border,
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Current balance',
                        style: TextStyle(
                          color: AppColors.of(context).textSecondary,
                          fontSize: AppTypography.caption,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        _money(_number(account['current_balance'])),
                        style: TextStyle(
                          color: AppColors.of(context).accent,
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
        Expanded(
          child: visible.isEmpty
              ? _empty('No ledger entries for the selected dates.')
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    0,
                    AppSpacing.md,
                    AppSpacing.lg,
                  ),
                  itemCount: visible.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(height: AppSpacing.sm),
                  itemBuilder: (context, index) {
                    final item = visible[index];
                    final entry = item.entry;
                    final debit = _number(entry['debit']);
                    final credit = _number(entry['credit']);
                    final isDebit = debit != 0;
                    return Card(
                      color: AppColors.of(context).surface,
                      elevation: 0,
                      margin: EdgeInsets.zero,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        side: BorderSide(color: AppColors.of(context).border),
                      ),
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.xs,
                        ),
                        title: Text(
                          _text(
                            entry,
                            'entry_type',
                            'entryType',
                            'Ledger entry',
                          ),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: AppSpacing.xs),
                          child: Text(
                            [
                              _shortDate(
                                _parseDate(entry, 'entry_date', 'entryDate'),
                              ),
                              _text(entry, 'voucher_no', 'voucherNo'),
                              _text(entry, 'description'),
                            ].where((value) => value.isNotEmpty).join(' · '),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        trailing: SizedBox(
                          width: 122,
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text(
                                isDebit ? 'Debit' : 'Credit',
                                style: TextStyle(
                                  color: AppColors.of(context).textSecondary,
                                  fontSize: AppTypography.label,
                                ),
                              ),
                              Text(
                                _money(isDebit ? debit : credit),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: isDebit
                                      ? AppColors.of(context).danger
                                      : AppColors.of(context).success,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                'Balance ${_money(item.balance)}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: AppColors.of(context).textMuted,
                                  fontSize: 10,
                                ),
                              ),
                            ],
                          ),
                        ),
                        onTap: () => _editLedgerEntry(entry),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildVouchersTab() {
    final vouchers = _data.vouchers;
    if (vouchers.isEmpty) {
      return _empty(
        'No vouchers yet. Tap “New voucher” to add a receipt or payment.',
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.xxl,
      ),
      itemCount: vouchers.length,
      separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.sm),
      itemBuilder: (context, index) {
        final voucher = vouchers[index];
        final type = _text(voucher, 'voucher_type', 'voucherType');
        final isReceipt = type == 'CRV';
        return Card(
          color: AppColors.of(context).surface,
          elevation: 0,
          margin: EdgeInsets.zero,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
            side: BorderSide(color: AppColors.of(context).border),
          ),
          child: ListTile(
            contentPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
              vertical: AppSpacing.xs,
            ),
            leading: CircleAvatar(
              backgroundColor: isReceipt
                  ? AppColors.of(context).successSoft
                  : AppColors.of(context).warningSoft,
              foregroundColor: isReceipt
                  ? AppColors.of(context).success
                  : AppColors.of(context).warning,
              child: Icon(isReceipt ? Icons.south_west : Icons.north_east),
            ),
            title: Text(
              _text(voucher, 'voucher_no', 'voucherNo', type),
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Text(
                '${_text(voucher, 'party_title', 'partyTitle')} · '
                '${_shortDate(_parseDate(voucher, 'entry_date', 'entryDate'))}',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            trailing: SizedBox(
              width: 156,
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          isReceipt ? 'Received' : 'Paid',
                          style: TextStyle(
                            color: AppColors.of(context).textSecondary,
                            fontSize: AppTypography.label,
                          ),
                        ),
                        Text(
                          _money(
                            _number(
                              voucher['net_amount'] ?? voucher['netAmount'],
                            ),
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                  PopupMenuButton<String>(
                    tooltip: 'Voucher actions',
                    onSelected: (action) {
                      if (action == 'edit') _editVoucher(voucher);
                      if (action == 'void') _deleteVoucher(voucher);
                    },
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 'edit', child: Text('Edit voucher')),
                      PopupMenuItem(value: 'void', child: Text('Void voucher')),
                    ],
                  ),
                ],
              ),
            ),
            onTap: () => _editVoucher(voucher),
          ),
        );
      },
    );
  }

  Widget _buildTransactionsTab() {
    final transactions =
        <({String kind, Map<String, dynamic> row})>[
          ..._data.sales.map((row) => (kind: 'sale', row: row)),
          ..._data.purchases.map((row) => (kind: 'purchase', row: row)),
          ..._data.returns.map((row) => (kind: 'return', row: row)),
        ]..sort(
          (a, b) => _parseDate(
            b.row,
            'entryDate',
            'entry_date',
          ).compareTo(_parseDate(a.row, 'entryDate', 'entry_date')),
        );

    final visible = transactions.where((item) {
      if (_transactionFilter == 'Sales' && item.kind != 'sale') return false;
      if (_transactionFilter == 'Purchases' && item.kind != 'purchase') {
        return false;
      }
      if (_transactionFilter == 'Returns' && item.kind != 'return') {
        return false;
      }
      final query = _transactionSearch.trim().toLowerCase();
      if (query.isEmpty) return true;
      return [
        _text(item.row, 'voucherNo', 'voucher_no'),
        _text(item.row, 'partyTitle', 'party_title'),
        _text(item.row, 'description'),
        item.kind,
      ].any((text) => text.toLowerCase().contains(query));
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.md,
            AppSpacing.lg,
            AppSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _transactionSearchController,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  labelText: 'Search transactions',
                  hintText: 'Voucher number or account',
                  suffixIcon: _transactionSearch.isEmpty
                      ? null
                      : IconButton(
                          tooltip: 'Clear search',
                          onPressed: () {
                            _transactionSearchController.clear();
                            setState(() => _transactionSearch = '');
                          },
                          icon: const Icon(Icons.close),
                        ),
                ),
                onChanged: (value) =>
                    setState(() => _transactionSearch = value),
              ),
              const SizedBox(height: AppSpacing.sm),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final filter in const [
                      'All',
                      'Sales',
                      'Purchases',
                      'Returns',
                    ])
                      Padding(
                        padding: const EdgeInsets.only(right: AppSpacing.sm),
                        child: ChoiceChip(
                          label: Text(filter),
                          selected: _transactionFilter == filter,
                          showCheckmark: false,
                          onSelected: (_) =>
                              setState(() => _transactionFilter = filter),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xs),
                child: Text(
                  '${visible.length} ${visible.length == 1 ? 'transaction' : 'transactions'}',
                  style: TextStyle(
                    color: AppColors.of(context).textSecondary,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: visible.isEmpty
              ? _empty(
                  _transactionSearch.isEmpty
                      ? 'No transactions match this filter.'
                      : 'No transactions match your search. Try another voucher number or account.',
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.xs,
                    AppSpacing.md,
                    AppSpacing.xxl,
                  ),
                  itemCount: visible.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(height: AppSpacing.sm),
                  itemBuilder: (context, index) {
                    final item = visible[index];
                    final row = item.row;
                    final title = switch (item.kind) {
                      'sale' => 'Sale',
                      'purchase' => 'Purchase',
                      _ => 'Sales return',
                    };
                    return Card(
                      color: AppColors.of(context).surface,
                      elevation: 0,
                      margin: EdgeInsets.zero,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        side: BorderSide(color: AppColors.of(context).border),
                      ),
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.xs,
                        ),
                        title: Text(
                          '$title · ${_text(row, 'voucherNo', 'voucher_no')}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: AppSpacing.xs),
                          child: Text(
                            '${_text(row, 'partyTitle', 'party_title')} · '
                            '${_shortDate(_parseDate(row, 'entryDate', 'entry_date'))}',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        trailing: SizedBox(
                          width: 132,
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  _money(_transactionAmount(item.kind, row)),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.end,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              PopupMenuButton<String>(
                                tooltip: 'Transaction actions',
                                onSelected: (action) {
                                  if (action == 'edit') {
                                    _editTransaction(item.kind, row);
                                  }
                                  if (action == 'delete') {
                                    _deleteTransaction(item.kind, row);
                                  }
                                },
                                itemBuilder: (_) => const [
                                  PopupMenuItem(
                                    value: 'edit',
                                    child: Text('Edit'),
                                  ),
                                  PopupMenuItem(
                                    value: 'delete',
                                    child: Text('Delete transaction'),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        onTap: () => _editTransaction(item.kind, row),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _empty(String message) {
    final colors = AppColors.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(
                color: colors.surfaceMuted,
                borderRadius: BorderRadius.circular(AppRadius.lg),
              ),
              child: Icon(
                Icons.inbox_outlined,
                color: colors.textSecondary,
                size: 28,
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              message,
              textAlign: TextAlign.center,
              style: TextStyle(
                color: colors.textSecondary,
                fontSize: AppTypography.body,
                height: 1.4,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _pickDate({required bool isFrom}) async {
    final selected = await showDatePicker(
      context: context,
      initialDate: (isFrom ? _fromDate : _toDate) ?? DateTime.now(),
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected == null) return;
    setState(() {
      if (isFrom) {
        _fromDate = selected;
      } else {
        _toDate = selected;
      }
    });
  }

  Future<void> _editAccount([Map<String, dynamic>? account]) async {
    final result = await showDialog<MutationOutcome>(
      context: context,
      builder: (_) => _AccountEditor(repository: _repository, account: account),
    );
    if (result != null) await _afterMutation(result);
  }

  Future<void> _deleteAccount(Map<String, dynamic> account) async {
    if (!await _confirm('Archive ${_text(account, 'name')}?')) return;
    final payload = Map<String, dynamic>.from(account)..['deleted'] = true;
    await _runMutation(
      () => _repository.saveAccount(
        payload,
        expectedUpdatedAt: _optionalUpdatedAt(account),
      ),
    );
  }

  Future<void> _chooseVoucherType() async {
    final type = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.call_received),
              title: const Text('Cash Receipt (CRV)'),
              onTap: () => Navigator.pop(context, 'CRV'),
            ),
            ListTile(
              leading: const Icon(Icons.call_made),
              title: const Text('Cash Payment (CPV)'),
              onTap: () => Navigator.pop(context, 'CPV'),
            ),
          ],
        ),
      ),
    );
    if (type != null) _editVoucher(null, initialType: type);
  }

  Future<void> _editVoucher(
    Map<String, dynamic>? voucher, {
    String initialType = 'CRV',
  }) async {
    final result = await showDialog<MutationOutcome>(
      context: context,
      builder: (_) => _VoucherEditor(
        repository: _repository,
        accounts: _data.accounts,
        voucher: voucher,
        initialType: initialType,
      ),
    );
    if (result != null) await _afterMutation(result);
  }

  Future<void> _deleteVoucher(Map<String, dynamic> voucher) async {
    if (!await _confirm('Void ${_text(voucher, 'voucher_no', 'voucherNo')}?')) {
      return;
    }
    await _runMutation(() => _repository.deleteVoucher(voucher));
  }

  Future<void> _editLedgerEntry(Map<String, dynamic> entry) async {
    final type = _text(entry, 'entry_type', 'entryType').toUpperCase();
    if (type == 'CRV' || type == 'CPV') {
      final voucher = _firstOrNull(
        _data.vouchers.where((row) => _text(row, 'id') == _text(entry, 'id')),
      );
      if (voucher != null) await _editVoucher(voucher);
      return;
    }

    final id = _text(entry, 'id');
    for (final item in [
      (kind: 'sale', rows: _data.sales),
      (kind: 'purchase', rows: _data.purchases),
      (kind: 'return', rows: _data.returns),
    ]) {
      final row = _firstOrNull(
        item.rows.where((value) => _text(value, 'id') == id),
      );
      if (row != null) {
        await _editTransaction(item.kind, row);
        return;
      }
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('This ledger entry cannot be edited here.'),
        ),
      );
    }
  }

  Future<void> _editTransaction(
    String kind,
    Map<String, dynamic> transaction,
  ) async {
    final result = await showDialog<MutationOutcome>(
      context: context,
      builder: (_) => _TransactionEditor(
        repository: _repository,
        accounts: _data.accounts,
        kind: kind,
        transaction: transaction,
      ),
    );
    if (result != null) await _afterMutation(result);
  }

  Future<void> _deleteTransaction(
    String kind,
    Map<String, dynamic> transaction,
  ) async {
    final name = _text(transaction, 'voucherNo', 'voucher_no', kind);
    if (!await _confirm('Delete transaction $name?')) return;
    final expectedUpdatedAt = _optionalUpdatedAt(transaction);
    if (expectedUpdatedAt == null) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('This transaction has no concurrency timestamp.'),
          ),
        );
      }
      return;
    }
    final payload = Map<String, dynamic>.from(transaction);
    await _runMutation(
      () => _repository.saveTransaction(
        kind: kind,
        payload: payload,
        expectedUpdatedAt: expectedUpdatedAt,
        deleted: true,
      ),
    );
  }

  Future<void> _afterMutation(MutationOutcome result) async {
    await _load();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          result.queued
              ? 'Saved on this device. It will sync when online.'
              : 'Changes saved.',
        ),
      ),
    );
  }

  Future<bool> _confirm(String message) async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          content: Text(message),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Confirm'),
            ),
          ],
        ),
      ) ??
      false;
}

class _AccountEditor extends StatefulWidget {
  const _AccountEditor({required this.repository, this.account});

  final AdminDataRepository repository;
  final Map<String, dynamic>? account;

  @override
  State<_AccountEditor> createState() => _AccountEditorState();
}

class _AccountEditorState extends State<_AccountEditor> {
  late final TextEditingController _name;
  late final TextEditingController _phone;
  late final TextEditingController _area;
  late final TextEditingController _address;
  late final TextEditingController _opening;
  late String _type;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final account = widget.account ?? const <String, dynamic>{};
    _name = TextEditingController(text: _text(account, 'name'));
    _phone = TextEditingController(text: _text(account, 'phone'));
    _area = TextEditingController(
      text: _text(account, 'area_name', 'areaName'),
    );
    _address = TextEditingController(text: _text(account, 'address'));
    _opening = TextEditingController(
      text: _text(account, 'opening_balance', 'openingBalance', '0'),
    );
    _type = _isSupplier(account) ? 'Supplier' : 'Customer';
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _area.dispose();
    _address.dispose();
    _opening.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final openingBalance = double.tryParse(_opening.text.trim());
    if (name.isEmpty || openingBalance == null) {
      setState(() => _error = 'Enter a name and a valid opening balance.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final previous = widget.account ?? const <String, dynamic>{};
    final now = DateTime.now().toUtc().toIso8601String();
    final payload = <String, dynamic>{
      'id': _text(previous, 'id', null, makeAdminId('party')),
      'name': name,
      'party_type_id': _type == 'Supplier' ? 'pt-2' : 'pt-1',
      'party_type_name': _type,
      'contact_person': _text(previous, 'contact_person', 'contactPerson'),
      'phone': _phone.text.trim(),
      'email': _text(previous, 'email'),
      'province_id': _text(previous, 'province_id', 'provinceId'),
      'province_name': _text(previous, 'province_name', 'provinceName'),
      'area_id': _text(previous, 'area_id', 'areaId'),
      'area_name': _area.text.trim(),
      'city': _text(previous, 'city'),
      'address': _address.text.trim(),
      'ntn': _text(previous, 'ntn'),
      'opening_balance': openingBalance,
      'status': _text(previous, 'status', null, 'active'),
      'created_at': _text(previous, 'created_at', null, now),
    };
    try {
      final result = await widget.repository.saveAccount(
        payload,
        expectedUpdatedAt: _optionalUpdatedAt(previous),
      );
      if (mounted) Navigator.pop(context, result);
    } catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'Could not save account: $error';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.account == null ? 'Add account' : 'Edit account'),
    content: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Account name',
                hintText: 'Enter customer or supplier name',
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            DropdownButtonFormField<String>(
              initialValue: _type,
              decoration: const InputDecoration(
                labelText: 'Account type',
                prefixIcon: Icon(Icons.people_outline),
              ),
              items: const ['Customer', 'Supplier']
                  .map(
                    (value) =>
                        DropdownMenuItem(value: value, child: Text(value)),
                  )
                  .toList(),
              onChanged: (value) {
                if (value != null) setState(() => _type = value);
              },
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Phone number',
                prefixIcon: Icon(Icons.phone_outlined),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _area,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Area',
                prefixIcon: Icon(Icons.location_on_outlined),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _address,
              textCapitalization: TextCapitalization.sentences,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Address',
                prefixIcon: Icon(Icons.home_outlined),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _opening,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Opening balance',
                prefixIcon: Icon(Icons.account_balance_wallet_outlined),
                helperText:
                    'Use a negative amount if the account is in credit.',
              ),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.md),
                child: Text(
                  _error!,
                  style: TextStyle(
                    color: AppColors.of(context).danger,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: _saving ? null : () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        onPressed: _saving ? null : _save,
        child: _saving
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : const Text('Save account'),
      ),
    ],
  );
}

class _VoucherEditor extends StatefulWidget {
  const _VoucherEditor({
    required this.repository,
    required this.accounts,
    required this.initialType,
    this.voucher,
  });

  final AdminDataRepository repository;
  final List<Map<String, dynamic>> accounts;
  final String initialType;
  final Map<String, dynamic>? voucher;

  @override
  State<_VoucherEditor> createState() => _VoucherEditorState();
}

class _VoucherEditorState extends State<_VoucherEditor> {
  late String _type;
  late String? _accountId;
  late DateTime _date;
  late final TextEditingController _amount;
  late final TextEditingController _discount;
  late final TextEditingController _remarks;
  String _paymentMode = 'Cash';
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final row = widget.voucher ?? const <String, dynamic>{};
    _type = _text(row, 'voucher_type', 'voucherType', widget.initialType);
    _accountId = _text(row, 'party_id', 'partyId').isEmpty
        ? (widget.accounts.isEmpty ? null : _text(widget.accounts.first, 'id'))
        : _text(row, 'party_id', 'partyId');
    _date = _parseDate(row, 'entry_date', 'entryDate');
    _amount = TextEditingController(text: _text(row, 'amount', null, '0'));
    _discount = TextEditingController(text: _text(row, 'discount', null, '0'));
    _remarks = TextEditingController(text: _text(row, 'remarks'));
    _paymentMode = _text(row, 'payment_mode', 'paymentMode', 'Cash');
  }

  @override
  void dispose() {
    _amount.dispose();
    _discount.dispose();
    _remarks.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final account = _firstOrNull(
      widget.accounts.where((row) => _text(row, 'id') == _accountId),
    );
    final amount = double.tryParse(_amount.text.trim());
    final discount = double.tryParse(_discount.text.trim());
    if (account == null || amount == null || discount == null || amount <= 0) {
      setState(() => _error = 'Choose an account and enter valid amounts.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final previous = widget.voucher ?? const <String, dynamic>{};
    final now = DateTime.now().toUtc().toIso8601String();
    final payload = <String, dynamic>{
      'id': _text(previous, 'id', null, makeAdminId('voucher')),
      'voucher_type': _type,
      if (_text(previous, 'voucher_no', 'voucherNo').isNotEmpty)
        'voucher_no': _text(previous, 'voucher_no', 'voucherNo'),
      'manual_no': _text(previous, 'manual_no', 'manualNo'),
      'entry_date': _date.toIso8601String().substring(0, 10),
      'party_id': _accountId,
      'party_title': _text(account, 'name'),
      'party_type': _text(account, 'party_type_name', 'partyTypeName'),
      'phone': _text(account, 'phone'),
      'area_name': _text(account, 'area_name', 'areaName'),
      'city': _text(account, 'city'),
      'amount': amount,
      'discount': discount,
      'net_amount': amount + discount,
      'payment_mode': _paymentMode,
      'account_title': _text(previous, 'account_title', 'accountTitle'),
      'cheque_or_ref_no': _text(previous, 'cheque_or_ref_no', 'chequeOrRefNo'),
      'remarks': _remarks.text.trim(),
      'created_at': _text(previous, 'created_at', null, now),
    };
    try {
      final result = await widget.repository.saveVoucher(
        _type,
        payload,
        expectedUpdatedAt: _optionalUpdatedAt(previous),
      );
      if (mounted) Navigator.pop(context, result);
    } catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'Could not save voucher: $error';
        });
      }
    }
  }

  Future<void> _pickDate() async {
    final selected = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected != null) setState(() => _date = selected);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(
      widget.voucher == null
          ? 'New ${_type == 'CRV' ? 'cash receipt' : 'cash payment'}'
          : 'Edit ${_type == 'CRV' ? 'cash receipt' : 'cash payment'}',
    ),
    content: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.voucher == null)
              DropdownButtonFormField<String>(
                initialValue: _type,
                decoration: const InputDecoration(
                  labelText: 'Voucher type',
                  prefixIcon: Icon(Icons.receipt_long),
                ),
                items: const ['CRV', 'CPV']
                    .map(
                      (value) =>
                          DropdownMenuItem(value: value, child: Text(value)),
                    )
                    .toList(),
                onChanged: (value) {
                  if (value != null) setState(() => _type = value);
                },
              ),
            if (widget.voucher == null) const SizedBox(height: AppSpacing.md),
            DropdownButtonFormField<String>(
              initialValue: _accountId,
              decoration: const InputDecoration(
                labelText: 'Account',
                prefixIcon: Icon(Icons.person_outline),
              ),
              items: widget.accounts
                  .map(
                    (row) => DropdownMenuItem(
                      value: _text(row, 'id'),
                      child: Text(_text(row, 'name')),
                    ),
                  )
                  .toList(),
              onChanged: (value) => setState(() => _accountId = value),
            ),
            const SizedBox(height: AppSpacing.md),
            OutlinedButton.icon(
              onPressed: _pickDate,
              icon: const Icon(Icons.calendar_month),
              label: Text('Date: ${_shortDate(_date)}'),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _amount,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Amount',
                prefixIcon: Icon(Icons.payments_outlined),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _discount,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Discount',
                prefixIcon: Icon(Icons.discount_outlined),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            DropdownButtonFormField<String>(
              initialValue: _paymentMode,
              decoration: const InputDecoration(
                labelText: 'Payment method',
                prefixIcon: Icon(Icons.account_balance_outlined),
              ),
              items: const ['Cash', 'Bank', 'Cheque', 'Other']
                  .map(
                    (value) =>
                        DropdownMenuItem(value: value, child: Text(value)),
                  )
                  .toList(),
              onChanged: (value) {
                if (value != null) setState(() => _paymentMode = value);
              },
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _remarks,
              decoration: const InputDecoration(
                labelText: 'Notes (optional)',
                prefixIcon: Icon(Icons.notes),
              ),
              maxLines: 2,
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: AppSpacing.md),
                child: Text(
                  _error!,
                  style: TextStyle(
                    color: AppColors.of(context).danger,
                    fontSize: AppTypography.caption,
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: _saving ? null : () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        onPressed: _saving ? null : _save,
        child: _saving
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : const Text('Save voucher'),
      ),
    ],
  );
}

class _TransactionEditor extends StatefulWidget {
  const _TransactionEditor({
    required this.repository,
    required this.accounts,
    required this.kind,
    required this.transaction,
  });

  final AdminDataRepository repository;
  final List<Map<String, dynamic>> accounts;
  final String kind;
  final Map<String, dynamic> transaction;

  @override
  State<_TransactionEditor> createState() => _TransactionEditorState();
}

class _TransactionEditorState extends State<_TransactionEditor> {
  late String? _accountId;
  late DateTime _date;
  late final TextEditingController _amount;
  late final TextEditingController _paid;
  late final TextEditingController _description;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final row = widget.transaction;
    _accountId = _text(row, 'partyId', 'party_id');
    _date = _parseDate(row, 'entryDate', 'entry_date');
    _amount = TextEditingController(
      text: _text(row, _amountField, _snakeAmountField, '0'),
    );
    _paid = TextEditingController(
      text: _text(row, 'paidAmount', 'paid_amount', '0'),
    );
    _description = TextEditingController(
      text: _text(row, 'description', 'remarks'),
    );
  }

  String get _amountField => switch (widget.kind) {
    'sale' => 'netAmount',
    'purchase' => 'grandTotal',
    _ => 'totalAmount',
  };

  String get _snakeAmountField => switch (widget.kind) {
    'sale' => 'net_amount',
    'purchase' => 'grand_total',
    _ => 'total_amount',
  };

  @override
  void dispose() {
    _amount.dispose();
    _paid.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final amount = double.tryParse(_amount.text.trim());
    final paid = double.tryParse(_paid.text.trim());
    final account = _firstOrNull(
      widget.accounts.where((row) => _text(row, 'id') == _accountId),
    );
    final expectedUpdatedAt = _text(widget.transaction, 'updated_at');
    if (amount == null ||
        amount < 0 ||
        (widget.kind == 'sale' && paid == null) ||
        expectedUpdatedAt.isEmpty) {
      setState(
        () => _error = 'Enter a valid amount. This transaction must have an updated_at value to be edited safely.',
      );
      return;
    }
    if (_accountId != null && account == null) {
      setState(() => _error = 'The selected account is no longer available.');
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });
    final original = widget.transaction;
    final payload = Map<String, dynamic>.from(original);
    _putField(
      payload,
      original,
      'entryDate',
      'entry_date',
      _date.toIso8601String().substring(0, 10),
    );
    if (account != null) {
      _putField(payload, original, 'partyId', 'party_id', _accountId);
      _putField(
        payload,
        original,
        'partyTitle',
        'party_title',
        _text(account, 'name'),
      );
    }
    _putField(payload, original, _amountField, _snakeAmountField, amount);
    _putField(
      payload,
      original,
      'description',
      'description',
      _description.text.trim(),
    );
    if (widget.kind == 'sale') {
      _putField(payload, original, 'paidAmount', 'paid_amount', paid);
      _putField(payload, original, 'balanceDue', 'balance_due', amount - paid!);
    }
    try {
      final result = await widget.repository.saveTransaction(
        kind: widget.kind,
        payload: payload,
        expectedUpdatedAt: expectedUpdatedAt,
      );
      if (mounted) Navigator.pop(context, result);
    } catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'Could not save transaction: $error';
        });
      }
    }
  }

  Future<void> _pickDate() async {
    final selected = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected != null) setState(() => _date = selected);
  }

  @override
  Widget build(BuildContext context) {
    final title = switch (widget.kind) {
      'sale' => 'Edit sale',
      'purchase' => 'Edit purchase',
      _ => 'Edit sales return',
    };
    return AlertDialog(
      title: Text(title),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              DropdownButtonFormField<String>(
                initialValue: _accountId,
                decoration: const InputDecoration(
                  labelText: 'Account',
                  prefixIcon: Icon(Icons.person_outline),
                ),
                items: widget.accounts
                    .map(
                      (row) => DropdownMenuItem(
                        value: _text(row, 'id'),
                        child: Text(_text(row, 'name')),
                      ),
                    )
                    .toList(),
                onChanged: (value) => setState(() => _accountId = value),
              ),
              const SizedBox(height: AppSpacing.md),
              OutlinedButton.icon(
                onPressed: _pickDate,
                icon: const Icon(Icons.calendar_month),
                label: Text('Date: ${_shortDate(_date)}'),
              ),
              const SizedBox(height: AppSpacing.md),
              TextField(
                controller: _amount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: switch (widget.kind) {
                    'sale' => 'Net amount',
                    'purchase' => 'Grand total',
                    _ => 'Return total',
                  },
                  prefixIcon: const Icon(Icons.payments_outlined),
                ),
              ),
              if (widget.kind == 'sale') const SizedBox(height: AppSpacing.md),
              if (widget.kind == 'sale')
                TextField(
                  controller: _paid,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: 'Paid amount',
                    prefixIcon: Icon(Icons.price_check_outlined),
                  ),
                ),
              const SizedBox(height: AppSpacing.md),
              TextField(
                controller: _description,
                decoration: const InputDecoration(
                  labelText: 'Description (optional)',
                  prefixIcon: Icon(Icons.notes),
                ),
                maxLines: 2,
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.md),
                  child: Text(
                    _error!,
                    style: TextStyle(
                      color: AppColors.of(context).danger,
                      fontSize: AppTypography.caption,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Save changes'),
        ),
      ],
    );
  }
}

void _putField(
  Map<String, dynamic> payload,
  Map<String, dynamic> original,
  String camel,
  String snake,
  dynamic value,
) {
  payload[original.containsKey(snake) ? snake : camel] = value;
}

double _ledgerDelta(Map<String, dynamic> entry, Map<String, dynamic> account) {
  final debit = _number(entry['debit']);
  final credit = _number(entry['credit']);
  return _isSupplier(account) ? credit - debit : debit - credit;
}

double _transactionAmount(String kind, Map<String, dynamic> row) {
  if (kind == 'sale') {
    return _number(row['netAmount'] ?? row['net_amount']);
  }
  if (kind == 'purchase') {
    return _number(row['grandTotal'] ?? row['grand_total']);
  }
  return _number(row['totalAmount'] ?? row['total_amount']);
}

int _compareLedger(Map<String, dynamic> a, Map<String, dynamic> b) {
  final dateCompare = _parseDate(
    a,
    'entry_date',
    'entryDate',
  ).compareTo(_parseDate(b, 'entry_date', 'entryDate'));
  if (dateCompare != 0) return dateCompare;
  final createdCompare = _text(
    a,
    'created_at',
    'createdAt',
  ).compareTo(_text(b, 'created_at', 'createdAt'));
  if (createdCompare != 0) return createdCompare;
  return _text(a, 'id').compareTo(_text(b, 'id'));
}

bool _isSupplier(Map<String, dynamic> account) {
  final type = _text(account, 'party_type_name', 'partyTypeName').toLowerCase();
  final id = _text(account, 'party_type_id', 'partyTypeId').toLowerCase();
  return type.contains('supplier') || type.contains('vendor') || id == 'pt-2';
}

String _text(
  Map<String, dynamic> row,
  String first, [
  String? second,
  String fallback = '',
]) {
  final value = row[first] ?? (second == null ? null : row[second]);
  return value == null ? fallback : value.toString();
}

String? _optionalUpdatedAt(Map<String, dynamic> row) {
  final value = _text(row, 'updated_at');
  return value.isEmpty ? null : value;
}

T? _firstOrNull<T>(Iterable<T> values) {
  final iterator = values.iterator;
  return iterator.moveNext() ? iterator.current : null;
}

double _number(dynamic value) {
  if (value is num) return value.toDouble();
  return double.tryParse(value?.toString() ?? '') ?? 0;
}

DateTime _parseDate(Map<String, dynamic> row, String first, [String? second]) {
  return DateTime.tryParse(_text(row, first, second)) ?? DateTime(2000);
}

DateTime _day(DateTime date) => DateTime(date.year, date.month, date.day);

DateTime _dayEnd(DateTime date) =>
    DateTime(date.year, date.month, date.day, 23, 59, 59, 999);

String _shortDate(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-'
    '${date.month.toString().padLeft(2, '0')}-'
    '${date.day.toString().padLeft(2, '0')}';

String _money(double value) => value.toStringAsFixed(2);
