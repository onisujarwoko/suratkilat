/**
 * Core.gs — Pintu masuk REST API (doGet/doPost), router & RBAC, sesi HMAC, cache berversi,
 * Script Properties satu pintu, audit log, antrean notifikasi, dan utilitas umum.
 * Frontend memanggil: POST text/plain { action, token, data } → JSON { success, data, message }.
 */

// ============================================================ Script Properties (satu pintu)
var _PROP_MEMO = null;
function props_() { return PropertiesService.getScriptProperties(); }
function prop_(key, def) {
  if (!_PROP_MEMO) _PROP_MEMO = props_().getProperties();
  var v = _PROP_MEMO[key];
  return v === undefined || v === null || v === '' ? (def === undefined ? '' : def) : v;
}
function setProp_(key, val) { props_().setProperty(key, String(val)); if (_PROP_MEMO) _PROP_MEMO[key] = String(val); }
function setProps_(obj) { props_().setProperties(obj); if (_PROP_MEMO) Object.keys(obj).forEach(function (k) { _PROP_MEMO[k] = String(obj[k]); }); }
function delProp_(key) { props_().deleteProperty(key); if (_PROP_MEMO) delete _PROP_MEMO[key]; }

// ============================================================ Respons
function ok_(data, message) { return { success: true, data: data === undefined ? null : data, message: message || '' }; }
function fail_(message, extra) { var r = { success: false, data: null, message: message || 'Terjadi kesalahan.' }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); return r; }
function jsonOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function UserError(msg) { this.message = msg; this.user = true; }
function tolak_(msg) { throw new UserError(msg); }
function pesanError_(e) {
  if (e && e.user) return e.message;
  var m = String((e && e.message) || e || '');
  console.error('ERROR: ' + m);
  if (/Service invoked too many times|quota/i.test(m)) return 'Kuota layanan Google sedang penuh. Coba lagi beberapa menit lagi.';
  if (/Lock|lock timeout/i.test(m)) return 'Server sedang sibuk memproses permintaan lain. Coba lagi.';
  return 'Kesalahan server: ' + m.slice(0, 160);
}

// ============================================================ Utilitas
function sekarang_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function hariIni_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function fmt_(d, pola) { return Utilities.formatDate(d, TZ, pola || 'yyyy-MM-dd HH:mm:ss'); }
function keTanggal_(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  var m2 = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m2) return new Date(+m2[3], +m2[2] - 1, +m2[1]);
  var d = new Date(s); return isNaN(d) ? null : d;
}
function tahunDari_(v) { var d = keTanggal_(v); return d ? d.getFullYear() : 0; }
function tambahTahun_(v, n) { var d = keTanggal_(v) || new Date(); return Utilities.formatDate(new Date(d.getFullYear() + Number(n || 0), d.getMonth(), d.getDate()), TZ, 'yyyy-MM-dd'); }
function selisihHari_(a, b) { var x = keTanggal_(a), y = keTanggal_(b); if (!x || !y) return null; return Math.round((Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) - Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())) / 864e5); }
function uuid_(awalan) { return (awalan ? awalan + '-' : '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16); }
function str_(v) { return v === null || v === undefined ? '' : String(v); }
function bersih_(v, maks) { return str_(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maks || 2000); }
function emailNorm_(v) { return str_(v).trim().toLowerCase(); }
function emailValid_(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str_(v)); }
function jsonAman_(s, def) { try { return s ? JSON.parse(s) : def; } catch (e) { return def; } }
function hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function sha256Hex_(bytesOrStr) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytesOrStr)); }
function esc_(s) { return str_(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function acak_(n, huruf) {
  huruf = huruf || 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  var s = '';
  while (s.length < n) {
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random())
      .forEach(function (b) { if (s.length < n) s += huruf[(b & 0xff) % huruf.length]; });
  }
  return s;
}
function sandiAcak_(n) { var s = acak_(n || 16); return /\d/.test(s) && /[A-Za-z]/.test(s) ? s : sandiAcak_(n); }
function hashPass_(pass, salt) {
  var h = String(pass);
  for (var i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeHmacSha256Signature(h + salt, salt));
  return h;
}
function samaAman_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var r = 0; for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function samarkan_(v) { v = String(v || ''); return !v ? '' : v.length <= 8 ? '••••••' : v.slice(0, 4) + '••••••' + v.slice(-3); }
var POLA_RAHASIA = /(token|password|passwd|sandi|secret|rahasia|credential|kredensial|api[_-]?key|apikey|hash|salt|authorization|otp|pin|idtoken|b64|base64)/i;
function redaksi_(o, d) {
  d = d || 0;
  if (o === null || typeof o !== 'object' || d > 4) return o;
  if (Array.isArray(o)) return o.map(function (x) { return redaksi_(x, d + 1); });
  var out = {};
  Object.keys(o).forEach(function (k) { out[k] = POLA_RAHASIA.test(k) ? '[DISAMARKAN]' : redaksi_(o[k], d + 1); });
  return out;
}

// ============================================================ Kunci (Lock) — tidak bersarang
var _LOCK_DEPTH = 0, _LOCK = null;
function dalamKunci_(fn, ms) {
  if (_LOCK_DEPTH > 0) { _LOCK_DEPTH++; try { return fn(); } finally { _LOCK_DEPTH--; } }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ms || 20000)) tolak_('Server sedang sibuk (antrean penuh). Coba lagi beberapa detik lagi.');
  _LOCK_DEPTH = 1; _LOCK = lock;
  try { return fn(); } finally { _LOCK_DEPTH = 0; _LOCK = null; lock.releaseLock(); }
}

// ============================================================ Cache besar dipecah (CacheX) + versi
var CacheX = {
  SZ: 90000,
  c: function () { return CacheService.getScriptCache(); },
  get: function (key) {
    try {
      var c = this.c(), head = c.get(key);
      if (head == null) return null;
      if (head.indexOf('__chunks:') !== 0) return JSON.parse(head);
      var n = +head.slice(9), keys = [];
      for (var i = 0; i < n; i++) keys.push(key + '#' + i);
      var parts = c.getAll(keys), s = '';
      for (var j = 0; j < n; j++) { if (parts[keys[j]] == null) return null; s += parts[keys[j]]; }
      return JSON.parse(s);
    } catch (e) { return null; }
  },
  put: function (key, val, ttl) {
    try {
      var s = JSON.stringify(val), c = this.c();
      if (s.length <= this.SZ) { c.put(key, s, ttl || 21600); return true; }
      var n = Math.ceil(s.length / this.SZ); if (n > 40) return false;
      var m = {}; for (var i = 0; i < n; i++) m[key + '#' + i] = s.substr(i * this.SZ, this.SZ);
      c.putAll(m, ttl || 21600); c.put(key, '__chunks:' + n, ttl || 21600);
      return true;
    } catch (e) { return false; }
  },
  del: function (key) { try { this.c().remove(key); } catch (e) { } }
};
var _VERS = null;
function semuaVer_() {
  if (_VERS) return _VERS;
  var nama = Object.keys(SKEMA).concat(['sys']), keys = nama.map(function (n) { return 'ver_' + n; });
  var got = CacheService.getScriptCache().getAll(keys), baru = {};
  _VERS = {};
  nama.forEach(function (n) {
    var v = got['ver_' + n];
    if (!v) { v = String(Date.now()) + Math.floor(Math.random() * 1000); baru['ver_' + n] = v; }
    _VERS[n] = v;
  });
  if (Object.keys(baru).length) CacheService.getScriptCache().putAll(baru, 21600);
  return _VERS;
}
function ver_(nama) { return semuaVer_()[nama] || '0'; }
function bump_(nama) {
  var v = String(Date.now()) + Math.floor(Math.random() * 1000);
  CacheService.getScriptCache().put('ver_' + nama, v, 21600);
  if (_VERS) _VERS[nama] = v;
}

// ============================================================ Sesi: token HMAC tanpa penyimpanan
function secret_() {
  var s = prop_('SESSION_SECRET');
  if (!s) { s = acak_(64); setProp_('SESSION_SECRET', s); }
  return s;
}
function hmac_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret_())).replace(/=+$/, ''); }
function buatSesi_(email, role, nama, darurat) {
  var now = Date.now();
  var p = { e: email, r: role, n: nama || '', i: now, x: now + SESI_JAM * 3600e3, d: darurat ? 1 : 0 };
  var body = Utilities.base64EncodeWebSafe(JSON.stringify(p)).replace(/=+$/, '');
  return 'h1.' + body + '.' + hmac_(body);
}
function verifyToken_(t) {
  try {
    var parts = String(t || '').split('.');
    if (parts.length !== 3 || parts[0] !== 'h1') return null;
    if (!samaAman_(hmac_(parts[1]), parts[2])) return null;
    if (CacheService.getScriptCache().get('rvt_' + parts[2].slice(0, 40))) return null;   // logout
    var b = parts[1]; while (b.length % 4) b += '=';
    var p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
    if (!p.x || p.x < Date.now()) return null;
    var rev = Number(CacheService.getScriptCache().get('rev_' + p.e) || prop_('REV_' + p.e) || 0);
    if (p.i < rev) return null;
    return { email: p.e, role: p.r, nama: p.n || '', exp: p.x, darurat: !!p.d, sig: parts[2] };
  } catch (e) { return null; }
}
function revokeAll_(email) { var t = String(Date.now()); setProp_('REV_' + email, t); CacheService.getScriptCache().put('rev_' + email, t, 21600); }

/** Konteks pengguna dari token; peran & status selalu dicek ulang ke sheet Pengguna (ter-cache). */
function sesi_(token) {
  var p = verifyToken_(token);
  if (!p) return null;
  if (p.darurat) return { email: 'darurat', role: 'superadmin', nama: 'Akses Darurat', unit: '', darurat: true, sig: p.sig };
  var u = penggunaByEmail_(p.email);
  if (!u || u.Status !== 'Aktif') return null;
  return { email: u.Email, role: normPeran_(u.Peran), nama: u.Nama, unit: u.ID_Unit, darurat: false, sig: p.sig };
}
function normPeran_(p) { p = str_(p).toLowerCase().trim(); return SEMUA_PERAN.indexOf(p) >= 0 ? p : 'pemohon'; }

// ============================================================ Audit (ditulis sekali di akhir permintaan)
var _AUDIT = [];
function audit_(ctx, aksi, idTerkait, detail) {
  _AUDIT.push([sekarang_(), (ctx && ctx.email) || 'publik', aksi, str_(idTerkait).slice(0, 120), str_(detail).slice(0, 480)]);
}
function flushAudit_() {
  if (!_AUDIT.length) return;
  var rows = _AUDIT.map(function (r) { return r.map(selAman_); }); _AUDIT = [];
  var sh = sh_('Log_Audit');
  if (rows.length === 1) sh.appendRow(rows[0]);
  else dalamKunci_(function () { sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows); }, 10000);
}

// ============================================================ Antrean notifikasi (Gmail) — dikirim di luar jalur respons
var _NQ = [], _NOTIF_LANGSUNG = false;
function antreNotif_(kepada, subjek, isiHtml) {
  kepada = emailNorm_(kepada);
  if (!kepada || kepada === 'darurat' || !emailValid_(kepada)) return;
  if (str_(pengaturan_('NOTIF_EMAIL_AKTIF')).toLowerCase() === 'tidak') return;
  _NQ.push([uuid_('nq'), sekarang_(), kepada, subjek.slice(0, 200), isiHtml.slice(0, 8000), 'Menunggu', 0, '']);
}
function flushNotif_() {
  if (!_NQ.length) return 0;
  var rows = _NQ.map(function (r) { return r.map(selAman_); }), n = rows.length; _NQ = [];
  var sh = sh_('Antrean_Notif');
  dalamKunci_(function () { sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows); }, 10000);
  CacheService.getScriptCache().remove('nq_kosong');
  return n;
}

// ============================================================ Router
var _ROUTES = null;
function routes_() {
  if (_ROUTES) return _ROUTES;
  var SA = ['superadmin'], AP = ['approver'], SAAP = ['superadmin', 'approver'], ALL = SEMUA_PERAN;
  _ROUTES = {
    // publik
    'ping': { pub: true, fn: function () { return ok_({ pong: true, app: APP_NAME }); } },
    'auth.config': { pub: true, fn: apiAuthConfig_ },
    'auth.google': { pub: true, fn: apiAuthGoogle_, write: true },
    'auth.darurat': { pub: true, fn: apiAuthDarurat_, write: true },
    'verif.cek': { pub: true, fn: apiVerifCek_ },
    'drain': { pub: true, fn: apiDrain_, write: true },
    // sesi & awal
    'auth.logout': { roles: ALL, fn: apiLogout_, write: true },
    'auth.keluarSemua': { roles: ALL, fn: apiKeluarSemua_, write: true },
    'boot': { roles: ALL, fn: apiBoot_ },
    'dash.data': { roles: ALL, fn: apiDashData_ },
    'badge': { roles: ALL, fn: apiBadge_ },
    'sistem.ringkas': { roles: ALL, fn: apiRingkasSistem_ },
    // surat keluar
    'surat.list': { roles: ALL, fn: apiSuratList_ },
    'surat.get': { roles: ALL, fn: apiSuratGet_ },
    'surat.simpan': { roles: ALL, fn: apiSuratSimpan_, write: true },
    'surat.ajukan': { roles: ALL, fn: apiSuratAjukan_, write: true },
    'surat.setujui': { roles: AP, fn: apiSuratSetujui_, write: true },
    'surat.revisi': { roles: AP, fn: apiSuratRevisi_, write: true },
    'surat.batal': { roles: ALL, fn: apiSuratBatal_, write: true },
    'surat.terbitUlang': { roles: SAAP, fn: apiSuratTerbitUlang_, write: true },
    'surat.pratinjau': { roles: ALL, fn: apiSuratPratinjau_ },
    'surat.pdf': { roles: ALL, fn: apiSuratPdf_ },
    'surat.arsipkan': { roles: SA, fn: apiSuratArsipkan_, write: true },
    'surat.versi': { roles: ALL, fn: apiSuratVersi_ },
    // template
    'template.get': { roles: ALL, fn: apiTemplateGet_ },
    'template.simpan': { roles: SA, fn: apiTemplateSimpan_, write: true },
    'template.pindai': { roles: SA, fn: apiTemplatePindai_, write: true },
    'template.contoh': { roles: SA, fn: apiTemplateContoh_, write: true },
    // surat masuk & disposisi
    'masuk.list': { roles: ALL, fn: apiMasukList_ },
    'masuk.get': { roles: ALL, fn: apiMasukGet_ },
    'masuk.simpan': { roles: SA, fn: apiMasukSimpan_, write: true },
    'masuk.scan': { roles: ALL, fn: apiMasukScan_ },
    'masuk.arsipkan': { roles: SA, fn: apiMasukArsipkan_, write: true },
    'dispo.beri': { roles: AP, fn: apiDispoBeri_, write: true },
    'dispo.list': { roles: ALL, fn: apiDispoList_ },
    'dispo.update': { roles: ALL, fn: apiDispoUpdate_, write: true },
    // distribusi
    'eksp.list': { roles: SAAP, fn: apiEkspList_ },
    'eksp.simpan': { roles: SA, fn: apiEkspSimpan_, write: true },
    'eksp.email': { roles: SA, fn: apiEkspEmail_, write: true },
    'eksp.bukti': { roles: SAAP, fn: apiEkspBukti_ },
    // agenda, retensi, audit
    'agenda.list': { roles: ALL, fn: apiAgendaList_ },
    'retensi.list': { roles: SAAP, fn: apiRetensiList_ },
    'audit.list': { roles: SAAP, fn: apiAuditList_ },
    'registri.list': { roles: SAAP, fn: apiRegistriList_ },
    // master & pengguna
    'master.simpan': { roles: SA, fn: apiMasterSimpan_, write: true },
    'master.unggah': { roles: SA, fn: apiMasterUnggah_, write: true },
    'master.gambar': { roles: SA, fn: apiMasterGambar_ },
    'pengguna.list': { roles: SAAP, fn: apiPenggunaList_ },
    'penomoran.list': { roles: SAAP, fn: apiPenomoranList_ },
    'pin.atur': { roles: AP, fn: apiPinAtur_, write: true },
    // pengaturan & sistem
    'pengaturan.get': { roles: SA, fn: apiPengaturanGet_ },
    'pengaturan.simpan': { roles: SA, fn: apiPengaturanSimpan_, write: true },
    'rahasia.simpan': { roles: SA, fn: apiRahasiaSimpan_, write: true },
    'darurat.ganti': { roles: SA, fn: apiDaruratGanti_, write: true },
    'sistem.status': { roles: SA, fn: apiSistemStatus_ },
    'sistem.backup': { roles: SA, fn: apiSistemBackup_, write: true },
    'migrasi.jalankan': { roles: SA, fn: apiMigrasiJalankan_, write: true }
  };
  return _ROUTES;
}

function jalankan_(action, data, token, ctxAda) {
  var r = routes_()[action];
  if (!r) return fail_('Aksi tidak dikenal: ' + action);
  var ctx = ctxAda || null;
  if (!r.pub) {
    ctx = ctx || sesi_(token);
    if (!ctx) return fail_('Sesi berakhir. Silakan masuk kembali.', { code: 'AUTH' });
    if (r.roles && r.roles.indexOf(ctx.role) < 0) return fail_('Anda tidak memiliki akses untuk aksi ini.', { code: 'FORBIDDEN' });
  }
  return r.fn(ctx, data || {});
}

function doPost(e) {
  var t0 = Date.now(), res, action = '';
  _AUDIT = []; _NQ = [];
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    action = String(body.action || '');
    if (action === 'batch') res = apiBatch_(body.token, body.data || {});
    else res = jalankan_(action, body.data, body.token);
  } catch (err) {
    _NQ = [];
    res = fail_(pesanError_(err));
  }
  try { flushAudit_(); } catch (x) { console.error('audit: ' + x.message); }
  var nq = 0;
  try { if (res && res.success) nq = flushNotif_(); } catch (x) { console.error('notif: ' + x.message); }
  res = res || fail_('Tidak ada respons.');
  if (nq) res.nq = nq;
  res.ms = Date.now() - t0; res.v = APP_VERSION;
  if (res.ms > 5000) console.warn('LAMBAT ' + action + ' ' + res.ms + ' ms');
  return jsonOut_(res);
}

/** Batch: maks. 10 aksi BACA dalam satu eksekusi (hemat cold start & kuota). */
function apiBatch_(token, d) {
  var calls = (d.calls || []).slice(0, 10), ctx = null, hasil = [];
  calls.forEach(function (c) {
    var r = routes_()[c.action];
    if (!r) { hasil.push(fail_('Aksi tidak dikenal: ' + c.action)); return; }
    if (r.write) { hasil.push(fail_('Aksi tulis tidak boleh di-batch.')); return; }
    if (!r.pub && !ctx) ctx = sesi_(token);
    try { hasil.push(jalankan_(c.action, c.data, token, r.pub ? null : ctx)); }
    catch (e) { hasil.push(fail_(pesanError_(e))); }
  });
  return ok_({ results: hasil });
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.v) return halamanVerifikasi_(p.v);
    if (p.w) { warmCaches_(p.w === 'admin' ? 'admin' : 'pub'); return jsonOut_({ success: true, warm: true }); }
    return jsonOut_({ success: true, app: APP_NAME, version: APP_VERSION, message: 'SuratKilat API aktif', waktu: sekarang_() });
  } catch (err) {
    return jsonOut_(fail_(pesanError_(err)));
  }
}
