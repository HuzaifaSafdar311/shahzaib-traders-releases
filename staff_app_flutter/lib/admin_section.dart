import 'dart:async';
import 'dart:math';

import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'theme.dart';

const _adminEmail = String.fromEnvironment('ADMIN_EMAIL');
const _adminTimeout = Duration(minutes: 5);
const _lockDuration = Duration(seconds: 30);

class AdminPinScreen extends StatefulWidget {
  const AdminPinScreen({super.key});

  @override
  State<AdminPinScreen> createState() => _AdminPinScreenState();
}

class _AdminPinScreenState extends State<AdminPinScreen> {
  String _pin = '';
  String? _message;
  int _wrongAttempts = 0;
  DateTime? _lockedUntil;
  Timer? _lockTimer;
  bool _isSigningIn = false;

  void _appendDigit(String digit) {
    if (_isSigningIn || _lockedUntil != null || _pin.length == 6) return;
    setState(() {
      _message = null;
      _pin += digit;
    });
    if (_pin.length == 6) unawaited(_signIn());
  }

  Future<void> _signIn() async {
    if (_adminEmail.trim().isEmpty) {
      setState(() {
        _message =
            'Admin email is not configured. Set ADMIN_EMAIL and restart.';
        _pin = '';
      });
      return;
    }

    setState(() => _isSigningIn = true);
    try {
      await Supabase.instance.client.auth.signInWithPassword(
        email: _adminEmail.trim(),
        password: _pin,
      );
      if (!mounted) return;
      _pin = '';
      _wrongAttempts = 0;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(builder: (_) => const AdminPanel()),
      );
    } on AuthApiException catch (error) {
      if (!mounted) return;
      final invalidCredentials =
          error.code == 'invalid_credentials' || error.statusCode == '400';
      setState(() {
        _pin = '';
        _message = invalidCredentials
            ? 'Incorrect PIN.'
            : 'Could not sign in: ${error.message}';
      });
      if (invalidCredentials) {
        _wrongAttempts++;
        if (_wrongAttempts >= 5) _startLockout();
      }
    } on AuthException catch (error) {
      if (mounted) {
        setState(() {
          _pin = '';
          _message = 'Could not sign in: ${error.message}';
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _pin = '';
          _message = 'Could not sign in: $error';
        });
      }
    } finally {
      if (mounted) setState(() => _isSigningIn = false);
    }
  }

  void _startLockout() {
    _lockedUntil = DateTime.now().add(_lockDuration);
    _wrongAttempts = 0;
    _lockTimer?.cancel();
    _lockTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (DateTime.now().isBefore(_lockedUntil!)) {
        setState(() => _message = 'Too many attempts. Try again shortly.');
      } else {
        timer.cancel();
        setState(() {
          _lockedUntil = null;
          _message = null;
        });
      }
    });
  }

  @override
  void dispose() {
    _lockTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);
    final locked = _lockedUntil != null;

    return Scaffold(
      appBar: AppBar(title: const Text('Admin access')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.xl),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    'Enter your 6-digit PIN',
                    style: TextStyle(
                      color: colors.text,
                      fontSize: AppTypography.section,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: List<Widget>.generate(
                      6,
                      (index) => Container(
                        width: 15,
                        height: 15,
                        margin: const EdgeInsets.symmetric(horizontal: 8),
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: index < _pin.length
                              ? colors.accent
                              : colors.border,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  SizedBox(
                    height: 42,
                    child: Text(
                      _message ?? '',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: colors.danger,
                        fontSize: AppTypography.caption,
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  for (final row in const [
                    ['1', '2', '3'],
                    ['4', '5', '6'],
                    ['7', '8', '9'],
                  ])
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: row.map(_keyButton).toList(),
                    ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      _keyButton(''),
                      _keyButton('0'),
                      SizedBox(
                        width: 76,
                        height: 60,
                        child: IconButton(
                          tooltip: 'Delete digit',
                          onPressed: locked || _isSigningIn || _pin.isEmpty
                              ? null
                              : () => setState(
                                  () =>
                                      _pin = _pin.substring(0, _pin.length - 1),
                                ),
                          icon: const Icon(Icons.backspace_outlined),
                        ),
                      ),
                    ],
                  ),
                  if (_isSigningIn)
                    const Padding(
                      padding: EdgeInsets.only(top: AppSpacing.md),
                      child: CircularProgressIndicator(),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _keyButton(String digit) {
    if (digit.isEmpty) return const SizedBox(width: 76, height: 60);
    return SizedBox(
      width: 76,
      height: 60,
      child: TextButton(
        onPressed: _lockedUntil != null || _isSigningIn
            ? null
            : () => _appendDigit(digit),
        child: Text(digit, style: const TextStyle(fontSize: 22)),
      ),
    );
  }
}

class _AdminRepository {
  _AdminRepository(this._client);

  final SupabaseClient _client;

  String get _updatedBy => _client.auth.currentUser?.id ?? '';

  Future<List<Map<String, dynamic>>> accounts() async {
    final rows = await _client
        .from('accounts')
        .select()
        .eq('deleted', false)
        .order('name');
    return rows.map((row) => Map<String, dynamic>.from(row)).toList();
  }

  Future<List<Map<String, dynamic>>> ledger({
    required Map<String, dynamic> account,
  }) async {
    final rows = await _client
        .from('ledger_entries')
        .select()
        .eq('account_id', account['id'])
        .eq('deleted', false)
        .order('entry_date')
        .order('created_at')
        .order('id');
    return rows.map((row) => Map<String, dynamic>.from(row)).toList();
  }

  Future<List<Map<String, dynamic>>> vouchers() async {
    final results = await Future.wait([
      _client.from('cpv').select().eq('deleted', false),
      _client.from('crv').select().eq('deleted', false),
    ]);
    final rows = results
        .expand((batch) => batch)
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    rows.sort((a, b) {
      final dateCompare = (b['entry_date'] as String? ?? '').compareTo(
        a['entry_date'] as String? ?? '',
      );
      return dateCompare != 0
          ? dateCompare
          : (b['created_at'] as String? ?? '').compareTo(
              a['created_at'] as String? ?? '',
            );
    });
    return rows;
  }

  Future<void> saveVoucher({
    required String type,
    required Map<String, dynamic> values,
  }) async {
    final table = type == 'CPV' ? 'cpv' : 'crv';
    final now = DateTime.now().toUtc().toIso8601String();
    final payloadValues = Map<String, dynamic>.from(values);
    final expectedUpdatedAt = payloadValues.remove('expected_updated_at');
    final payload = <String, dynamic>{
      ...payloadValues,
      'voucher_type': type,
      'updated_at': now,
      'updated_by': _updatedBy,
      'deleted': false,
    };
    if (expectedUpdatedAt is String) {
      final result = await _client
          .from(table)
          .update(payload)
          .eq('id', payload['id'])
          .eq('updated_at', expectedUpdatedAt)
          .select('id')
          .maybeSingle();
      if (result == null) {
        throw StateError('Voucher changed elsewhere. Refresh before editing.');
      }
    } else {
      await _client.from(table).insert(payload);
    }

    final amount = (payload['net_amount'] as num).toDouble();
    await _writeLedgerEntry({
      'id': payload['id'],
      'account_id': payload['party_id'],
      'entry_date': payload['entry_date'],
      'voucher_no': payload['voucher_no'],
      'entry_type': type,
      'description': payload['remarks'] ?? type,
      'debit': type == 'CPV' ? amount : 0,
      'credit': type == 'CRV' ? amount : 0,
      'balance': payload['new_balance'],
      'created_at': payload['created_at'],
      'updated_at': now,
      'updated_by': _updatedBy,
      'deleted': false,
    });
    await _recalculateBalance(payload['party_id'] as String);
  }

  Future<void> cancelVoucher(Map<String, dynamic> voucher) async {
    final type = voucher['voucher_type'] as String;
    final table = type == 'CPV' ? 'cpv' : 'crv';
    final now = DateTime.now().toUtc().toIso8601String();
    final changed = await _client
        .from(table)
        .update({'deleted': true, 'updated_at': now, 'updated_by': _updatedBy})
        .eq('id', voucher['id'])
        .eq('updated_at', voucher['updated_at'])
        .select('id')
        .maybeSingle();
    if (changed == null) {
      throw StateError('Voucher changed elsewhere. Refresh before cancelling.');
    }
    await _client
        .from('ledger_entries')
        .update({'deleted': true, 'updated_at': now, 'updated_by': _updatedBy})
        .eq('id', voucher['id']);
    await _recalculateBalance(voucher['party_id'] as String);
  }

  Future<void> _writeLedgerEntry(Map<String, dynamic> payload) async {
    final current = await _client
        .from('ledger_entries')
        .select('updated_at')
        .eq('id', payload['id'])
        .maybeSingle();
    if (current == null) {
      await _client.from('ledger_entries').insert(payload);
      return;
    }
    final result = await _client
        .from('ledger_entries')
        .update(payload)
        .eq('id', payload['id'])
        .eq('updated_at', current['updated_at'])
        .select('id')
        .maybeSingle();
    if (result == null) {
      throw StateError('Ledger changed elsewhere. Refresh before editing.');
    }
  }

  Future<void> _recalculateBalance(String accountId) async {
    final account = await _client
        .from('accounts')
        .select('opening_balance,party_type_id,party_type_name,updated_at')
        .eq('id', accountId)
        .single();
    final rows = await _client
        .from('ledger_entries')
        .select('id,entry_date,created_at,debit,credit,balance,updated_at')
        .eq('account_id', accountId)
        .eq('deleted', false)
        .order('entry_date')
        .order('created_at')
        .order('id');
    final supplier = _isSupplier(Map<String, dynamic>.from(account));
    var balance = _number(account['opening_balance']);
    for (final row in rows) {
      final debit = _number(row['debit']);
      final credit = _number(row['credit']);
      balance += supplier ? credit - debit : debit - credit;
      if ((_number(row['balance']) - balance).abs() >= 0.01) {
        final result = await _client
            .from('ledger_entries')
            .update({
              'balance': balance,
              'updated_at': DateTime.now().toUtc().toIso8601String(),
              'updated_by': _updatedBy,
            })
            .eq('id', row['id'])
            .eq('updated_at', row['updated_at'])
            .select('id')
            .maybeSingle();
        if (result == null) {
          throw StateError('Ledger changed during balance recalculation.');
        }
      }
    }
    final updatedAccount = await _client
        .from('accounts')
        .update({
          'current_balance': balance,
          'updated_at': DateTime.now().toUtc().toIso8601String(),
          'updated_by': _updatedBy,
        })
        .eq('id', accountId)
        .eq('updated_at', account['updated_at'])
        .select('id')
        .maybeSingle();
    if (updatedAccount == null) {
      throw StateError('Account changed during balance recalculation.');
    }
  }
}

class AdminPanel extends StatefulWidget {
  const AdminPanel({super.key});

  @override
  State<AdminPanel> createState() => _AdminPanelState();
}

class _AdminPanelState extends State<AdminPanel>
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  late final _AdminRepository _repository;
  late final TabController _tabs;
  Timer? _inactivityTimer;
  List<Map<String, dynamic>> _accounts = [];
  List<Map<String, dynamic>> _vouchers = [];
  Map<String, dynamic>? _selectedAccount;
  DateTime? _fromDate;
  DateTime? _toDate;
  bool _loading = true;
  bool _isSigningOut = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _repository = _AdminRepository(Supabase.instance.client);
    _tabs = TabController(length: 2, vsync: this)..addListener(_onTabChanged);
    _resetInactivityTimer();
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final values = await Future.wait([
        _repository.accounts(),
        _repository.vouchers(),
      ]);
      if (!mounted) return;
      setState(() {
        _accounts = values[0];
        _vouchers = values[1];
        if (_selectedAccount == null && _accounts.isNotEmpty) {
          _selectedAccount = _accounts.first;
        } else if (_selectedAccount != null) {
          final selectedId = _selectedAccount!['id'];
          final matches = _accounts
              .where((account) => account['id'] == selectedId)
              .toList();
          _selectedAccount = matches.isEmpty ? null : matches.first;
          if (_selectedAccount == null && _accounts.isNotEmpty) {
            _selectedAccount = _accounts.first;
          }
        }
      });
    } catch (error) {
      if (mounted) setState(() => _error = 'Could not load admin data: $error');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _onTabChanged() {
    if (_tabs.indexIsChanging) return;
    if (_tabs.index == 1) unawaited(_refreshVouchers());
  }

  Future<void> _refreshVouchers() async {
    try {
      final vouchers = await _repository.vouchers();
      if (mounted) setState(() => _vouchers = vouchers);
    } catch (error) {
      if (mounted) setState(() => _error = 'Could not load vouchers: $error');
    }
  }

  void _resetInactivityTimer() {
    _inactivityTimer?.cancel();
    _inactivityTimer = Timer(_adminTimeout, _signOut);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      unawaited(_signOut());
    }
  }

  Future<void> _signOut() async {
    if (_isSigningOut) return;
    _isSigningOut = true;
    _inactivityTimer?.cancel();
    try {
      await Supabase.instance.client.auth.signOut();
    } catch (error) {
      if (mounted) setState(() => _error = 'Sign out failed: $error');
    }
    if (mounted) {
      Navigator.of(context).popUntil((route) => route.isFirst);
    }
  }

  Future<void> _chooseDate({required bool start}) async {
    final selected = await showDatePicker(
      context: context,
      initialDate: (start ? _fromDate : _toDate) ?? DateTime.now(),
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected == null || !mounted) return;
    setState(() {
      if (start) {
        _fromDate = selected;
      } else {
        _toDate = selected;
      }
    });
  }

  Future<void> _editVoucher({
    Map<String, dynamic>? voucher,
    String? newType,
  }) async {
    if (_accounts.isEmpty) {
      setState(
        () => _error = 'Sync or create an account before adding vouchers.',
      );
      return;
    }
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _VoucherEditor(
        accounts: _accounts,
        existing: voucher,
        initialType: newType,
        repository: _repository,
      ),
    );
    if (saved == true) {
      await _load();
    }
  }

  Future<void> _cancelVoucher(Map<String, dynamic> voucher) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Cancel voucher?'),
        content: Text('This will soft-delete ${voucher['voucher_no']}.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Cancel voucher'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await _repository.cancelVoucher(voucher);
      await _load();
    } catch (error) {
      if (mounted) setState(() => _error = 'Could not cancel voucher: $error');
    }
  }

  @override
  void dispose() {
    _inactivityTimer?.cancel();
    _tabs.removeListener(_onTabChanged);
    _tabs.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = AppColors.of(context);
    return Focus(
      onKeyEvent: (_, _) {
        _resetInactivityTimer();
        return KeyEventResult.ignored;
      },
      child: Listener(
        onPointerDown: (_) => _resetInactivityTimer(),
        onPointerMove: (_) => _resetInactivityTimer(),
        child: Scaffold(
          appBar: AppBar(
            title: const Text('Admin'),
            actions: [
              IconButton(
                tooltip: 'Refresh',
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh),
              ),
              IconButton(
                tooltip: 'Sign out',
                onPressed: _signOut,
                icon: const Icon(Icons.logout),
              ),
            ],
            bottom: TabBar(
              controller: _tabs,
              tabs: const [
                Tab(text: 'Ledger'),
                Tab(text: 'Vouchers'),
              ],
            ),
          ),
          body: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? _AdminError(message: _error!, onRetry: _load)
              : TabBarView(
                  controller: _tabs,
                  children: [_buildLedger(colors), _buildVouchers(colors)],
                ),
        ),
      ),
    );
  }

  Widget _buildLedger(AppColors colors) {
    final account = _selectedAccount;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            children: [
              DropdownButtonFormField<String>(
                initialValue: account?['id'] as String?,
                decoration: const InputDecoration(labelText: 'Account'),
                items: _accounts
                    .map(
                      (item) => DropdownMenuItem<String>(
                        value: item['id'] as String,
                        child: Text(item['name'] as String? ?? ''),
                      ),
                    )
                    .toList(),
                onChanged: (id) {
                  setState(() {
                    _selectedAccount = _accounts.firstWhere(
                      (item) => item['id'] == id,
                    );
                  });
                },
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => _chooseDate(start: true),
                      child: Text(
                        _fromDate == null
                            ? 'From date'
                            : 'From ${_dateOnly(_fromDate!)}',
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => _chooseDate(start: false),
                      child: Text(
                        _toDate == null
                            ? 'To date'
                            : 'To ${_dateOnly(_toDate!)}',
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Clear date filter',
                    onPressed: () => setState(() {
                      _fromDate = null;
                      _toDate = null;
                    }),
                    icon: const Icon(Icons.filter_alt_off),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (account == null)
          const Expanded(
            child: Center(child: Text('No accounts have synced yet.')),
          )
        else
          Expanded(
            child: FutureBuilder<List<Map<String, dynamic>>>(
              key: ValueKey('${account['id']}:$_fromDate:$_toDate'),
              future: _repository.ledger(account: account),
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return _AdminError(
                    message: 'Could not load ledger: ${snapshot.error}',
                    onRetry: () => setState(() {}),
                  );
                }
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final entries = snapshot.data!;
                final supplier = _isSupplier(account);
                var balance = _number(account['opening_balance']);
                final visibleEntries = <Map<String, dynamic>>[];
                for (final entry in entries) {
                  final entryDate = entry['entry_date'] as String? ?? '';
                  final debit = _number(entry['debit']);
                  final credit = _number(entry['credit']);
                  final delta = supplier ? credit - debit : debit - credit;
                  if (_fromDate != null &&
                      entryDate.compareTo(_dateOnly(_fromDate!)) < 0) {
                    balance += delta;
                    continue;
                  }
                  if (_toDate != null &&
                      entryDate.compareTo(_dateOnly(_toDate!)) > 0) {
                    continue;
                  }
                  balance += delta;
                  entry['running_balance'] = balance;
                  visibleEntries.add(entry);
                }
                return Column(
                  children: [
                    Container(
                      width: double.infinity,
                      margin: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.md,
                      ),
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: colors.accentSoft,
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                      child: Text(
                        'Opening ${_money(_number(account['opening_balance']))}'
                        '  ·  Closing ${_money(balance)}',
                        style: TextStyle(
                          color: colors.text,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Expanded(
                      child: visibleEntries.isEmpty
                          ? const Center(child: Text('No ledger entries.'))
                          : ListView.separated(
                              padding: const EdgeInsets.all(AppSpacing.md),
                              itemCount: visibleEntries.length,
                              separatorBuilder: (_, _) =>
                                  const Divider(height: 1),
                              itemBuilder: (context, index) {
                                final entry = visibleEntries[index];
                                return ListTile(
                                  contentPadding: EdgeInsets.zero,
                                  title: Text(
                                    '${entry['voucher_no'] ?? ''} · ${entry['entry_type'] ?? ''}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  subtitle: Text(
                                    '${entry['entry_date'] ?? ''}\n'
                                    '${entry['description'] ?? ''}',
                                  ),
                                  isThreeLine: true,
                                  trailing: Text(
                                    _money(_number(entry['running_balance'])),
                                    textAlign: TextAlign.end,
                                  ),
                                );
                              },
                            ),
                    ),
                  ],
                );
              },
            ),
          ),
      ],
    );
  }

  Widget _buildVouchers(AppColors colors) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Row(
            children: [
              const Expanded(
                child: Text(
                  'Cash Payment and Receipt Vouchers',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              PopupMenuButton<String>(
                tooltip: 'Create voucher',
                onSelected: (type) => _editVoucher(newType: type),
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'CRV', child: Text('New CRV')),
                  PopupMenuItem(value: 'CPV', child: Text('New CPV')),
                ],
                child: const Row(
                  children: [Icon(Icons.add), SizedBox(width: 4), Text('New')],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _vouchers.isEmpty
              ? const Center(child: Text('No vouchers have synced yet.'))
              : ListView.separated(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md,
                  ),
                  itemCount: _vouchers.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, index) {
                    final voucher = _vouchers[index];
                    final type = voucher['voucher_type'] as String? ?? '';
                    return ListTile(
                      title: Text(
                        '${voucher['voucher_no'] ?? ''} · $type',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        '${voucher['entry_date'] ?? ''} · '
                        '${voucher['party_title'] ?? ''}',
                      ),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_money(_number(voucher['net_amount']))),
                          PopupMenuButton<String>(
                            onSelected: (action) {
                              if (action == 'edit') {
                                _editVoucher(voucher: voucher);
                              } else {
                                _cancelVoucher(voucher);
                              }
                            },
                            itemBuilder: (_) => const [
                              PopupMenuItem(value: 'edit', child: Text('Edit')),
                              PopupMenuItem(
                                value: 'cancel',
                                child: Text('Cancel'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _VoucherEditor extends StatefulWidget {
  const _VoucherEditor({
    required this.accounts,
    required this.existing,
    required this.initialType,
    required this.repository,
  });

  final List<Map<String, dynamic>> accounts;
  final Map<String, dynamic>? existing;
  final String? initialType;
  final _AdminRepository repository;

  @override
  State<_VoucherEditor> createState() => _VoucherEditorState();
}

class _VoucherEditorState extends State<_VoucherEditor> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _amount;
  late final TextEditingController _discount;
  late final TextEditingController _remarks;
  late String _type;
  late String _partyId;
  late DateTime _date;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final current = widget.existing;
    _type = current?['voucher_type'] as String? ?? widget.initialType ?? 'CRV';
    _partyId =
        current?['party_id'] as String? ??
        widget.accounts.first['id'] as String;
    _date =
        DateTime.tryParse(current?['entry_date'] as String? ?? '') ??
        DateTime.now();
    _amount = TextEditingController(
      text: current == null ? '' : '${current['amount'] ?? ''}',
    );
    _discount = TextEditingController(
      text: current == null ? '0' : '${current['discount'] ?? 0}',
    );
    _remarks = TextEditingController(
      text: current?['remarks'] as String? ?? '',
    );
  }

  Future<void> _selectDate() async {
    final selected = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
    );
    if (selected != null && mounted) setState(() => _date = selected);
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    final account = widget.accounts.firstWhere(
      (item) => item['id'] == _partyId,
    );
    final amount = double.parse(_amount.text.trim());
    final discount = double.parse(_discount.text.trim());
    final net = amount + discount;
    final supplier = _isSupplier(account);
    var previous = _number(account['current_balance']);
    final current = widget.existing;
    if (current != null) {
      final oldType = current['voucher_type'] as String? ?? _type;
      final oldNet = _number(current['net_amount']);
      final oldDelta = supplier
          ? (oldType == 'CRV' ? oldNet : -oldNet)
          : (oldType == 'CRV' ? -oldNet : oldNet);
      previous -= oldDelta;
    }
    final delta = supplier
        ? (_type == 'CRV' ? net : -net)
        : (_type == 'CRV' ? -net : net);
    final id = current?['id'] as String? ?? _newId();
    final voucherNo =
        current?['voucher_no'] as String? ??
        'M-$_type-${DateTime.now().microsecondsSinceEpoch}-${_newId().substring(0, 6)}';
    final now = DateTime.now().toUtc().toIso8601String();

    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.repository.saveVoucher(
        type: _type,
        values: {
          'id': id,
          'voucher_no': voucherNo,
          'manual_no': current?['manual_no'] ?? '',
          'entry_date': _dateOnly(_date),
          'party_id': _partyId,
          'party_title': account['name'],
          'party_type': account['party_type_name'] ?? '',
          'phone': account['phone'] ?? '',
          'area_name': account['area_name'] ?? '',
          'city': account['city'] ?? '',
          'previous_balance': previous,
          'amount': amount,
          'discount': discount,
          'net_amount': net,
          'new_balance': previous + delta,
          'payment_mode': current?['payment_mode'] ?? 'Cash',
          'account_title': current?['account_title'] ?? 'Main Cash Account',
          'cheque_or_ref_no': current?['cheque_or_ref_no'] ?? '',
          'remarks': _remarks.text.trim(),
          'created_at': current?['created_at'] ?? now,
          if (current != null) 'expected_updated_at': current['updated_at'],
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) setState(() => _error = 'Could not save voucher: $error');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  void dispose() {
    _amount.dispose();
    _discount.dispose();
    _remarks.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: AppSpacing.lg,
        right: AppSpacing.lg,
        top: AppSpacing.lg,
        bottom: MediaQuery.viewInsetsOf(context).bottom + AppSpacing.lg,
      ),
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                widget.existing == null ? 'New $_type' : 'Edit $_type',
                style: const TextStyle(
                  fontSize: AppTypography.section,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              DropdownButtonFormField<String>(
                initialValue: _type,
                decoration: const InputDecoration(labelText: 'Voucher type'),
                items: const [
                  DropdownMenuItem(value: 'CRV', child: Text('CRV · Receipt')),
                  DropdownMenuItem(value: 'CPV', child: Text('CPV · Payment')),
                ],
                onChanged: widget.existing == null
                    ? (value) {
                        if (value != null) setState(() => _type = value);
                      }
                    : null,
              ),
              const SizedBox(height: AppSpacing.sm),
              DropdownButtonFormField<String>(
                initialValue: _partyId,
                decoration: const InputDecoration(labelText: 'Account / party'),
                items: widget.accounts
                    .map(
                      (account) => DropdownMenuItem<String>(
                        value: account['id'] as String,
                        child: Text(account['name'] as String? ?? ''),
                      ),
                    )
                    .toList(),
                onChanged: widget.existing == null
                    ? (value) {
                        if (value != null) setState(() => _partyId = value);
                      }
                    : null,
              ),
              const SizedBox(height: AppSpacing.sm),
              OutlinedButton.icon(
                onPressed: _selectDate,
                icon: const Icon(Icons.calendar_today),
                label: Text(_dateOnly(_date)),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                controller: _amount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(labelText: 'Amount'),
                validator: (value) {
                  final number = double.tryParse(value?.trim() ?? '');
                  if (number == null || !number.isFinite || number <= 0) {
                    return 'Enter an amount greater than zero.';
                  }
                  return null;
                },
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                controller: _discount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(labelText: 'Discount'),
                validator: (value) {
                  final number = double.tryParse(value?.trim() ?? '');
                  if (number == null || !number.isFinite || number < 0) {
                    return 'Enter a valid non-negative discount.';
                  }
                  return null;
                },
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                controller: _remarks,
                decoration: const InputDecoration(labelText: 'Remarks'),
                maxLines: 2,
              ),
              if (_error != null) ...[
                const SizedBox(height: AppSpacing.sm),
                Text(
                  _error!,
                  style: TextStyle(color: AppColors.of(context).danger),
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              FilledButton(
                onPressed: _saving ? null : _save,
                child: Text(_saving ? 'Saving…' : 'Save voucher'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AdminError extends StatelessWidget {
  const _AdminError({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: AppSpacing.md),
            OutlinedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Retry'),
            ),
          ],
        ),
      ),
    );
  }
}

bool _isSupplier(Map<String, dynamic> account) {
  final type = (account['party_type_name'] ?? '').toString().toLowerCase();
  final id = (account['party_type_id'] ?? '').toString().toLowerCase();
  return type.contains('supplier') || type.contains('vendor') || id == 'pt-2';
}

double _number(dynamic value) => (value as num?)?.toDouble() ?? 0;

String _money(double value) => value.toStringAsFixed(2);

String _dateOnly(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-'
    '${date.month.toString().padLeft(2, '0')}-'
    '${date.day.toString().padLeft(2, '0')}';

String _newId() {
  final random = Random.secure();
  final suffix = List<int>.generate(
    16,
    (_) => random.nextInt(16),
  ).map((digit) => digit.toRadixString(16)).join();
  return 'mobile-${DateTime.now().microsecondsSinceEpoch}-$suffix';
}
