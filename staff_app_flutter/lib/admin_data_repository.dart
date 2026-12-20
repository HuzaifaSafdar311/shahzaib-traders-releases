import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class AdminDataSnapshot {
  const AdminDataSnapshot({
    required this.accounts,
    required this.ledgerEntries,
    required this.vouchers,
    required this.sales,
    required this.purchases,
    required this.returns,
  });

  final List<Map<String, dynamic>> accounts;
  final List<Map<String, dynamic>> ledgerEntries;
  final List<Map<String, dynamic>> vouchers;
  final List<Map<String, dynamic>> sales;
  final List<Map<String, dynamic>> purchases;
  final List<Map<String, dynamic>> returns;

  factory AdminDataSnapshot.fromJson(Map<String, dynamic> json) {
    List<Map<String, dynamic>> rows(String key) {
      final values = json[key];
      if (values is! List) return const [];
      return values
          .whereType<Map>()
          .map((row) => Map<String, dynamic>.from(row))
          .toList();
    }

    return AdminDataSnapshot(
      accounts: rows('accounts'),
      ledgerEntries: rows('ledgerEntries'),
      vouchers: rows('vouchers'),
      sales: rows('sales'),
      purchases: rows('purchases'),
      returns: rows('returns'),
    );
  }

  Map<String, dynamic> toJson() => {
    'accounts': accounts,
    'ledgerEntries': ledgerEntries,
    'vouchers': vouchers,
    'sales': sales,
    'purchases': purchases,
    'returns': returns,
  };
}

class MutationOutcome {
  const MutationOutcome({required this.queued, this.value});

  final bool queued;
  final dynamic value;
}

class AdminDataRepository {
  AdminDataRepository(this._client);

  static const _cacheKey = 'accounts_ledger_snapshot_v1';
  static const _queueKey = 'accounts_ledger_outbox_v1';
  final SupabaseClient _client;
  SharedPreferences? _preferences;
  Future<void> _queueLock = Future<void>.value();
  bool isOnline = true;
  String? syncError;
  bool isFlushing = false;

  Future<void> initialize() async {
    _preferences = await SharedPreferences.getInstance();
    await updateConnectivity(await Connectivity().checkConnectivity());
  }

  int get pendingCount => _pendingQueue.length;

  List<Map<String, dynamic>> get _pendingQueue {
    final raw = _preferences?.getString(_queueKey);
    if (raw == null || raw.isEmpty) return [];
    final decoded = jsonDecode(raw);
    if (decoded is! List) {
      throw const FormatException('The saved sync queue is not a JSON list.');
    }
    return decoded
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
  }

  Future<void> updateConnectivity(List<ConnectivityResult> results) async {
    isOnline = results.isNotEmpty && !results.contains(ConnectivityResult.none);
    if (isOnline) await flushPending();
  }

  Future<AdminDataSnapshot?> readCachedSnapshot() async {
    final raw = _preferences?.getString(_cacheKey);
    if (raw == null || raw.isEmpty) return null;
    final decoded = jsonDecode(raw);
    if (decoded is! Map) {
      throw const FormatException('The saved account cache is invalid.');
    }
    return AdminDataSnapshot.fromJson(Map<String, dynamic>.from(decoded));
  }

  Future<AdminDataSnapshot> loadSnapshot() async {
    if (!isOnline) {
      final cached = await readCachedSnapshot();
      if (cached == null) {
        throw StateError('No saved account data is available while offline.');
      }
      return cached;
    }

    final values = await Future.wait<List<Map<String, dynamic>>>([
      _loadRows(
        _client.from('accounts').select().eq('deleted', false).order('name'),
      ),
      _loadRows(
        _client
            .from('ledger_entries')
            .select()
            .eq('deleted', false)
            .order('entry_date')
            .order('created_at')
            .order('id'),
      ),
      _loadRows(_client.from('cpv').select().eq('deleted', false)),
      _loadRows(_client.from('crv').select().eq('deleted', false)),
      _loadRows(_client.from('sales').select().eq('deleted', false)),
      _loadRows(_client.from('purchases').select().eq('deleted', false)),
      _loadRows(_client.from('sales_returns').select().eq('deleted', false)),
    ]);

    final vouchers = [...values[2], ...values[3]]
      ..sort((a, b) {
        final dateOrder = _dateValue(
          b,
          'entry_date',
          'entryDate',
        ).compareTo(_dateValue(a, 'entry_date', 'entryDate'));
        if (dateOrder != 0) return dateOrder;
        return _dateValue(
          b,
          'created_at',
          'createdAt',
        ).compareTo(_dateValue(a, 'created_at', 'createdAt'));
      });

    final snapshot = AdminDataSnapshot(
      accounts: values[0],
      ledgerEntries: values[1],
      vouchers: vouchers,
      sales: values[4],
      purchases: values[5],
      returns: values[6],
    );
    await _preferences!.setString(_cacheKey, jsonEncode(snapshot.toJson()));
    if (pendingCount == 0) syncError = null;
    return snapshot;
  }

  Future<List<Map<String, dynamic>>> _loadRows(
    PostgrestTransformBuilder<List<Map<String, dynamic>>> query,
  ) async {
    final rows = await query;
    return rows.map((row) => Map<String, dynamic>.from(row)).toList();
  }

  Future<MutationOutcome> saveAccount(
    Map<String, dynamic> payload, {
    String? expectedUpdatedAt,
  }) => _runOrQueue('save_shared_account', {
    'p_payload': payload,
    'p_expected_updated_at': expectedUpdatedAt,
  });

  Future<MutationOutcome> saveVoucher(
    String type,
    Map<String, dynamic> payload, {
    String? expectedUpdatedAt,
  }) => _runOrQueue('save_shared_voucher', {
    'p_voucher_type': type,
    'p_payload': payload,
    'p_expected_updated_at': expectedUpdatedAt,
  });

  Future<MutationOutcome> deleteVoucher(Map<String, dynamic> voucher) =>
      _runOrQueue('delete_shared_voucher', {
        'p_voucher_type': _text(voucher, 'voucher_type', 'voucherType'),
        'p_id': _text(voucher, 'id', 'id'),
        'p_expected_updated_at': _optionalText(
          voucher,
          'updated_at',
          'updated_at',
        ),
      });

  Future<MutationOutcome> saveTransaction({
    required String kind,
    required Map<String, dynamic> payload,
    required String expectedUpdatedAt,
    List<Map<String, dynamic>>? items,
    bool deleted = false,
  }) => _runOrQueue('save_shared_transaction', {
    'p_kind': kind,
    'p_payload': payload,
    'p_items': items,
    'p_expected_updated_at': expectedUpdatedAt,
    'p_deleted': deleted,
  });

  Future<MutationOutcome> _runOrQueue(
    String function,
    Map<String, dynamic> params,
  ) async {
    if (!isOnline) {
      await _enqueue(function, params);
      await _optimisticallyApply(function, params);
      return const MutationOutcome(queued: true);
    }

    try {
      final result = await _client.rpc(function, params: params);
      return MutationOutcome(queued: false, value: result);
    } on SocketException catch (error) {
      return _queueAfterTransportFailure(function, params, error);
    } on HttpException catch (error) {
      return _queueAfterTransportFailure(function, params, error);
    } on TimeoutException catch (error) {
      return _queueAfterTransportFailure(function, params, error);
    }
  }

  Future<MutationOutcome> _queueAfterTransportFailure(
    String function,
    Map<String, dynamic> params,
    Object error,
  ) async {
    isOnline = false;
    syncError = error.toString();
    await _enqueue(function, params);
    await _optimisticallyApply(function, params);
    return const MutationOutcome(queued: true);
  }

  Future<void> _optimisticallyApply(
    String function,
    Map<String, dynamic> params,
  ) async {
    final cached = await readCachedSnapshot();
    if (cached == null) return;
    final accounts = cached.accounts
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final ledger = cached.ledgerEntries
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final vouchers = cached.vouchers
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final sales = cached.sales
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final purchases = cached.purchases
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final returns = cached.returns
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
    final now = DateTime.now().toUtc().toIso8601String();

    if (function == 'save_shared_account') {
      final payload = Map<String, dynamic>.from(params['p_payload'] as Map);
      payload['updated_at'] = now;
      final index = accounts.indexWhere(
        (row) => _text(row, 'id', 'id') == payload['id'],
      );
      if (payload['deleted'] == true) {
        accounts.removeWhere((row) => _text(row, 'id', 'id') == payload['id']);
      } else {
        if (index >= 0) {
          payload['current_balance'] =
              accounts[index]['current_balance'] ??
              payload['opening_balance'] ??
              0;
          accounts[index] = payload;
        } else {
          payload['current_balance'] = payload['opening_balance'] ?? 0;
          accounts.add(payload);
        }
      }
    } else if (function == 'save_shared_voucher') {
      final payload = Map<String, dynamic>.from(params['p_payload'] as Map);
      payload['updated_at'] = now;
      final id = _text(payload, 'id', 'id');
      final previous = _firstRow(vouchers, id);
      final oldLedger = _firstRow(ledger, id);
      vouchers.removeWhere((row) => _text(row, 'id', 'id') == id);
      if (_text(payload, 'voucher_no', 'voucherNo').isEmpty) {
        payload['voucher_no'] = 'PENDING-$id';
      }
      vouchers.insert(0, payload);
      ledger.removeWhere((row) => _text(row, 'id', 'id') == id);
      final entry = _voucherLedgerEntry(payload, oldLedger, now);
      ledger.add(entry);
      if (previous != null) {
        entry['created_at'] = _text(previous, 'created_at', 'createdAt');
      }
    } else if (function == 'delete_shared_voucher') {
      final id = _text(params, 'p_id', 'p_id');
      final previous = _firstRow(vouchers, id);
      final oldLedger = _firstRow(ledger, id);
      vouchers.removeWhere((row) => _text(row, 'id', 'id') == id);
      ledger.removeWhere((row) => _text(row, 'id', 'id') == id);
      if (previous == null && oldLedger == null) return;
    } else if (function == 'save_shared_transaction') {
      final kind = params['p_kind'] as String;
      final payload = Map<String, dynamic>.from(params['p_payload'] as Map);
      final deleted = params['p_deleted'] == true;
      payload['updated_at'] = now;
      final id = _text(payload, 'id', 'id');
      final rows = switch (kind) {
        'sale' => sales,
        'purchase' => purchases,
        _ => returns,
      };
      final previous = _firstRow(rows, id);
      rows.removeWhere((row) => _text(row, 'id', 'id') == id);
      final previousLedger = _firstRow(ledger, id);
      if (!deleted) rows.insert(0, payload);
      ledger.removeWhere((row) => _text(row, 'id', 'id') == id);
      if (!deleted) {
        final nextLedger = _transactionLedgerEntry(
          kind,
          payload,
          previousLedger,
          now,
        );
        if (nextLedger != null) ledger.add(nextLedger);
      }
      if (previous != null && !deleted) {
        payload['createdAt'] = previous['createdAt'] ?? previous['created_at'];
      }
    }

    _recalculateCachedBalances(accounts, ledger);
    final snapshot = AdminDataSnapshot(
      accounts: accounts,
      ledgerEntries: ledger,
      vouchers: vouchers,
      sales: sales,
      purchases: purchases,
      returns: returns,
    );
    await _preferences!.setString(_cacheKey, jsonEncode(snapshot.toJson()));
  }

  Future<void> _enqueue(String function, Map<String, dynamic> params) async {
    await _withQueueLock(() async {
      final queue = _pendingQueue;
      final id = _mutationId(function, params);
      final index = queue.indexWhere((item) => item['id'] == id);
      final previous = index < 0 ? null : queue[index];
      final queuedParams = Map<String, dynamic>.from(params);
      final expectedUpdatedAt = previous == null
          ? params['p_expected_updated_at']
          : previous['expected_updated_at'];
      if (previous != null &&
          queuedParams.containsKey('p_expected_updated_at')) {
        queuedParams['p_expected_updated_at'] = expectedUpdatedAt;
      }
      final request = <String, dynamic>{
        'id': id,
        'function': function,
        'params': queuedParams,
        'created_at':
            previous?['created_at'] ?? DateTime.now().toUtc().toIso8601String(),
        'expected_updated_at': expectedUpdatedAt,
        'revision': DateTime.now().microsecondsSinceEpoch,
      };
      if (index >= 0) {
        queue[index] = request;
      } else {
        queue.add(request);
      }
      await _saveQueue(queue);
    });
  }

  String _mutationId(String function, Map<String, dynamic> params) {
    final payload = params['p_payload'];
    final id = payload is Map ? payload['id'] : params['p_id'];
    final discriminator = function == 'save_shared_voucher'
        ? params['p_voucher_type']
        : params['p_kind'];
    return '$function:$discriminator:$id';
  }

  Future<void> flushPending() async {
    if (!isOnline || isFlushing || pendingCount == 0) return;
    isFlushing = true;
    syncError = null;
    try {
      while (true) {
        final queue = await _withQueueLock(() async => _pendingQueue);
        if (queue.isEmpty) break;
        final request = queue.first;
        dynamic result;
        try {
          result = await _client.rpc(
            request['function'] as String,
            params: Map<String, dynamic>.from(request['params'] as Map),
          );
        } catch (error) {
          syncError = error.toString();
          if (error is SocketException ||
              error is HttpException ||
              error is TimeoutException) {
            isOnline = false;
          }
          break;
        }
        await _completeQueueRequest(request, result);
      }
      if (pendingCount == 0) await loadSnapshot();
    } finally {
      isFlushing = false;
    }
  }

  Future<void> _completeQueueRequest(
    Map<String, dynamic> completed,
    dynamic result,
  ) async {
    await _withQueueLock(() async {
      final queue = _pendingQueue;
      final index = queue.indexWhere(
        (request) => request['id'] == completed['id'],
      );
      if (index < 0) return;
      final latest = queue[index];
      if (latest['revision'] == completed['revision']) {
        queue.removeAt(index);
      } else {
        final updatedAt = _updatedAtFromResult(result);
        if (updatedAt != null) {
          final params = Map<String, dynamic>.from(latest['params'] as Map);
          if (params.containsKey('p_expected_updated_at')) {
            params['p_expected_updated_at'] = updatedAt;
          }
          latest['params'] = params;
          latest['expected_updated_at'] = updatedAt;
        }
      }
      await _saveQueue(queue);
    });
  }

  String? _updatedAtFromResult(dynamic result) {
    if (result is Map) {
      final value = result['updated_at'] ?? result['updatedAt'];
      if (value != null && value.toString().isNotEmpty) return value.toString();
    }
    return null;
  }

  Future<T> _withQueueLock<T>(Future<T> Function() action) async {
    final previous = _queueLock;
    final release = Completer<void>();
    _queueLock = release.future;
    await previous;
    try {
      return await action();
    } finally {
      release.complete();
    }
  }

  Future<void> _saveQueue(List<Map<String, dynamic>> queue) async {
    await _preferences!.setString(_queueKey, jsonEncode(queue));
  }
}

String _text(Map<String, dynamic> row, String first, String second) =>
    (row[first] ?? row[second] ?? '').toString();

String? _optionalText(Map<String, dynamic> row, String first, String second) {
  final value = _text(row, first, second);
  return value.isEmpty ? null : value;
}

String _dateValue(Map<String, dynamic> row, String first, String second) =>
    _text(row, first, second);

Map<String, dynamic>? _firstRow(List<Map<String, dynamic>> rows, String id) {
  for (final row in rows) {
    if (_text(row, 'id', 'id') == id) return row;
  }
  return null;
}

Map<String, dynamic> _voucherLedgerEntry(
  Map<String, dynamic> voucher,
  Map<String, dynamic>? previous,
  String now,
) {
  final type = _text(voucher, 'voucher_type', 'voucherType').toUpperCase();
  final net = _number(voucher['net_amount'] ?? voucher['netAmount']);
  return {
    'id': _text(voucher, 'id', 'id'),
    'account_id': _text(voucher, 'party_id', 'partyId'),
    'entry_date': _text(voucher, 'entry_date', 'entryDate'),
    'voucher_no': _text(voucher, 'voucher_no', 'voucherNo'),
    'entry_type': type,
    'description': _text(voucher, 'remarks', 'remarks'),
    'debit': type == 'CPV' ? net : 0,
    'credit': type == 'CRV' ? net : 0,
    'created_at': _text(previous ?? const {}, 'created_at', 'createdAt').isEmpty
        ? now
        : _text(previous ?? const {}, 'created_at', 'createdAt'),
    'updated_at': now,
    'deleted': false,
  };
}

Map<String, dynamic>? _transactionLedgerEntry(
  String kind,
  Map<String, dynamic> transaction,
  Map<String, dynamic>? previous,
  String now,
) {
  final id = _text(transaction, 'id', 'id');
  final partyId = _text(transaction, 'partyId', 'party_id');
  if (partyId.isEmpty || partyId == 'walk-in') return null;
  var debit = 0.0;
  var credit = 0.0;
  var entryType = '';
  if (kind == 'sale') {
    if (_text(transaction, 'billStatus', 'bill_status') == 'Estimated') {
      return null;
    }
    entryType = 'Sale Bill';
    debit = _number(transaction['netAmount'] ?? transaction['net_amount']);
    credit = _number(transaction['paidAmount'] ?? transaction['paid_amount']);
  } else if (kind == 'purchase') {
    entryType =
        _text(transaction, 'paymentType', 'payment_type').toLowerCase() ==
            'cash'
        ? 'Purchase Bill (Cash)'
        : 'Purchase Bill';
    if (entryType == 'Purchase Bill') {
      credit = _number(transaction['grandTotal'] ?? transaction['grand_total']);
    }
  } else {
    entryType = 'Sale Return';
    if (_text(transaction, 'refundMode', 'refund_mode').toLowerCase() ==
        'credit') {
      credit = _number(
        transaction['totalAmount'] ?? transaction['total_amount'],
      );
    }
  }
  return {
    'id': id,
    'account_id': partyId,
    'entry_date': _text(transaction, 'entryDate', 'entry_date'),
    'voucher_no': _text(
      transaction,
      kind == 'return' ? 'returnNo' : 'voucherNo',
      kind == 'return' ? 'return_no' : 'voucher_no',
    ),
    'entry_type': entryType,
    'description': _text(transaction, 'description', 'description'),
    'debit': debit,
    'credit': credit,
    'created_at':
        _text(previous ?? transaction, 'created_at', 'createdAt').isEmpty
        ? now
        : _text(previous ?? transaction, 'created_at', 'createdAt'),
    'updated_at': now,
    'deleted': false,
  };
}

void _recalculateCachedBalances(
  List<Map<String, dynamic>> accounts,
  List<Map<String, dynamic>> ledger,
) {
  for (final account in accounts) {
    var balance = _number(
      account['opening_balance'] ?? account['openingBalance'],
    );
    final supplier = _isSupplier(account);
    final accountId = _text(account, 'id', 'id');
    for (final entry in ledger) {
      if (_text(entry, 'account_id', 'accountId') != accountId ||
          _isDeleted(entry['deleted'])) {
        continue;
      }
      final debit = _number(entry['debit']);
      final credit = _number(entry['credit']);
      balance += supplier ? credit - debit : debit - credit;
    }
    account['current_balance'] = balance;
  }
}

bool _isSupplier(Map<String, dynamic> account) {
  final type = _text(account, 'party_type_name', 'partyTypeName').toLowerCase();
  final id = _text(account, 'party_type_id', 'partyTypeId').toLowerCase();
  return type.contains('supplier') || type.contains('vendor') || id == 'pt-2';
}

bool _isDeleted(dynamic value) =>
    value == true || value == 1 || value?.toString().toLowerCase() == 'true';

double _number(dynamic value) {
  if (value is num) return value.toDouble();
  return double.tryParse(value?.toString() ?? '') ?? 0;
}

String makeAdminId(String prefix) {
  final random = Random.secure();
  final suffix = List<int>.generate(
    16,
    (_) => random.nextInt(16),
  ).map((digit) => digit.toRadixString(16)).join();
  return '$prefix-${DateTime.now().microsecondsSinceEpoch}-$suffix';
}
