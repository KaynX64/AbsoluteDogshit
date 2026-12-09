import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config/api_config.dart';

enum LocationUpdate { sent, retry, ended }

class ResponderLocationShare {
  ResponderLocationShare._(this._client, this._headers, this._url);

  static const _path = '/api/emergency/live-response/shares';
  static const _timeout = Duration(seconds: 5);
  final http.Client _client;
  final Map<String, String> _headers;
  final Uri _url;
  int _sequence = 0;

  static Future<ResponderLocationShare?> start(
    http.Client client,
    String token,
    int incidentId,
  ) async {
    final headers = {
      'Authorization': 'Bearer $token',
      'Content-Type': 'application/json',
    };
    final url = Uri.parse(ApiConfig.baseUrl + _path);
    final response = await client
        .post(url, headers: headers, body: jsonEncode({'alertId': incidentId}))
        .timeout(_timeout);
    if (response.statusCode != 201) return null;
    final id = jsonDecode(response.body)['id'];
    if (id is! String || !RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)) return null;
    return ResponderLocationShare._(client, headers, Uri.parse('$url/$id'));
  }

  Future<LocationUpdate> publish(
    double latitude,
    double longitude,
    double accuracy,
  ) async {
    try {
      final response = await _client
          .put(
            _url,
            headers: _headers,
            body: jsonEncode({
              'latitude': latitude,
              'longitude': longitude,
              'accuracy': accuracy,
              'sequence': ++_sequence,
            }),
          )
          .timeout(_timeout);
      if (response.statusCode == 204) return LocationUpdate.sent;
      if ([400, 401, 403, 404, 409, 410].contains(response.statusCode)) {
        return LocationUpdate.ended;
      }
    } catch (_) {
      // Recover on the next foreground GPS update. Nothing is queued offline.
    }
    return LocationUpdate.retry;
  }

  Future<void> stop() async {
    try {
      await _client.delete(_url, headers: _headers).timeout(_timeout);
    } catch (_) {
      // The server removes the last position when the share expires.
    }
  }
}
