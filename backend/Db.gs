/**
 * Db.gs — Lapisan database Google Sheets: baca sekali per eksekusi + cache berversi (CacheX),
 * tulis per baris/blok (bukan seluruh sheet), aman dari formula injection & hilangnya angka 0.
 */
var _SS = null, _TBL = {}, _HDR = {};

function ss_() { if (!_SS) { var id = prop_('SPREADSHEET_ID'); if (!id) tolak_('Aplikasi belum di-setup. Jalankan setupAppEnvironment() di editor Apps Script.'); _SS = SpreadsheetApp.openById(id); } return _SS; }
function sh_(nama) { var s = ss_().getSheetByName(nama); if (!s) tolak_('Sheet "' + nama + '" tidak ditemukan. Jalankan migrasiSkema() di editor.'); return s; }

/** Nilai sel aman: teks yang mirip angka/tanggal/rumus diberi apostrof agar tersimpan apa adanya. */
function selAman_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return fmt_(v);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  var s = String(v);
  if (/^[=+\-@]/.test(s) || (/^[\d\s.,:\/\-]+$/.test(s) && s.trim() !== '')) return "'" + s;
  return s;
}
function normSel_(v) {
  if (v instanceof Date) {
    var jam = v.getHours() + v.getMinutes() + v.getSeconds();
    return Utilities.formatDate(v, TZ, jam ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd');
  }
  return v;
}

/** Baca tabel utuh (memo per eksekusi + CacheX per versi). Jangan dipakai untuk Log_Audit/Antrean_Notif. */
function tbl_(nama, segar) {
  if (_TBL[nama] && !segar) return _TBL[nama];
  var key = 't_' + nama + '_' + ver_(nama), t = segar ? null : CacheX.get(key);
  if (!t) {
    var v = sh_(nama).getDataRange().getValues();
    t = { h: (v[0] || []).map(String), rows: v.slice(1).map(function (r) { return r.map(normSel_); }) };
    CacheX.put(key, t, 21600);
  }
  t.ix = {}; t.h.forEach(function (k, i) { if (k) t.ix[k] = i; });
  t.objs = null;
  _TBL[nama] = t;
  return t;
}
function barisKeObj_(t, r, i) { var o = { _r: i + 2 }; t.h.forEach(function (k, j) { if (k) o[k] = r[j] === undefined ? '' : r[j]; }); return o; }
/** Semua baris sebagai objek (baris kosong dilewati). */
function objs_(nama) {
  var t = tbl_(nama);
  if (!t.objs) {
    var kunci = KUNCI[nama] ? t.ix[KUNCI[nama]] : 0;
    t.objs = [];
    t.rows.forEach(function (r, i) { if (str_(r[kunci === undefined ? 0 : kunci]) !== '') t.objs.push(barisKeObj_(t, r, i)); });
  }
  return t.objs;
}
function cari_(nama, nilai, kolom) {
  kolom = kolom || KUNCI[nama];
  var t = tbl_(nama), j = t.ix[kolom];
  if (j === undefined) return null;
  var n = str_(nilai);
  for (var i = 0; i < t.rows.length; i++) if (str_(t.rows[i][j]) === n) return barisKeObj_(t, t.rows[i], i);
  return null;
}
function hdr_(nama) {
  if (_HDR[nama]) return _HDR[nama];
  var key = 'h_' + nama + '_' + ver_(nama), h = CacheX.get(key);
  if (!h) { var sh = sh_(nama); h = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String); CacheX.put(key, h, 21600); }
  _HDR[nama] = h; return h;
}
function lupakan_(nama) { delete _TBL[nama]; delete _HDR[nama]; bump_(nama); }

/** Tambah satu baris (appendRow atomik). */
function tambah_(nama, obj) {
  var h = hdr_(nama);
  sh_(nama).appendRow(h.map(function (k) { return selAman_(obj[k]); }));
  lupakan_(nama);
  return obj;
}
/** Tambah banyak baris sekaligus (satu setValues, di bawah kunci). */
function tambahBanyak_(nama, list) {
  if (!list.length) return 0;
  var h = hdr_(nama), rows = list.map(function (o) { return h.map(function (k) { return selAman_(o[k]); }); }), sh = sh_(nama);
  dalamKunci_(function () { sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows); });
  lupakan_(nama);
  return rows.length;
}
/**
 * Ubah satu baris berdasarkan kunci. Baris dibaca ulang dari sheet di dalam kunci (bukan dari cache)
 * lalu digabung dengan patch → tidak ada perubahan pengguna lain yang tertimpa.
 */
function ubah_(nama, id, patch, kolom) {
  kolom = kolom || KUNCI[nama];
  return dalamKunci_(function () {
    var t = tbl_(nama), j = t.ix[kolom], sh = sh_(nama), r = -1;
    for (var i = 0; i < t.rows.length; i++) if (str_(t.rows[i][j]) === str_(id)) { r = i + 2; break; }
    if (r > 0 && str_(normSel_(sh.getRange(r, j + 1).getValue())) !== str_(id)) r = -1;
    if (r < 0) { t = tbl_(nama, true); j = t.ix[kolom]; for (var k = 0; k < t.rows.length; k++) if (str_(t.rows[k][j]) === str_(id)) { r = k + 2; break; } }
    if (r < 0) tolak_('Data tidak ditemukan (' + nama + ': ' + id + ').');
    var baris = sh.getRange(r, 1, 1, t.h.length).getValues()[0].map(normSel_), obj = {};
    t.h.forEach(function (k, x) { if (patch.hasOwnProperty(k)) baris[x] = patch[k]; obj[k] = baris[x]; });
    sh.getRange(r, 1, 1, t.h.length).setValues([baris.map(selAman_)]);
    lupakan_(nama);
    obj._r = r;
    return obj;
  });
}
/** Ubah banyak baris sekaligus (satu setValues pada rentang min..max baris). patchMap: { id: patch } */
function ubahBanyak_(nama, patchMap, kolom) {
  var ids = Object.keys(patchMap); if (!ids.length) return 0;
  kolom = kolom || KUNCI[nama];
  return dalamKunci_(function () {
    var t = tbl_(nama, true), j = t.ix[kolom], posisi = {};
    t.rows.forEach(function (r, i) { var k = str_(r[j]); if (patchMap[k]) posisi[k] = i; });
    var idx = Object.keys(posisi).map(function (k) { return posisi[k]; });
    if (!idx.length) return 0;
    var min = Math.min.apply(null, idx), max = Math.max.apply(null, idx), sh = sh_(nama);
    var blok = sh.getRange(min + 2, 1, max - min + 1, t.h.length).getValues().map(function (r) { return r.map(normSel_); });
    Object.keys(posisi).forEach(function (k) {
      var b = blok[posisi[k] - min], p = patchMap[k];
      t.h.forEach(function (h, x) { if (p.hasOwnProperty(h)) b[x] = p[h]; });
    });
    sh.getRange(min + 2, 1, blok.length, t.h.length).setValues(blok.map(function (r) { return r.map(selAman_); }));
    lupakan_(nama);
    return idx.length;
  });
}

// ============================================================ Akses cepat data umum
function pengaturanSemua_() {
  var o = {};
  PENGATURAN_BAWAAN.forEach(function (p) { o[p[0]] = p[1]; });
  try { objs_('Konfigurasi_Sistem').forEach(function (r) { o[r.Kunci] = str_(r.Nilai); }); } catch (e) { }
  return o;
}
var _CFG = null;
function pengaturan_(k) { if (!_CFG) _CFG = pengaturanSemua_(); return _CFG[k] === undefined ? '' : _CFG[k]; }
function setPengaturan_(k, v, ket) {
  var ada = cari_('Konfigurasi_Sistem', k);
  if (ada) ubah_('Konfigurasi_Sistem', k, { Nilai: v });
  else tambah_('Konfigurasi_Sistem', { Kunci: k, Nilai: v, Keterangan: ket || '' });
  _CFG = null;
}
function penggunaByEmail_(email) { email = emailNorm_(email); if (!email) return null; var u = null; objs_('Pengguna').some(function (r) { if (emailNorm_(r.Email) === email) { u = r; return true; } }); return u; }
function pejabatById_(id) { return cari_('Pejabat', id); }
function pejabatByEmail_(email) {
  email = emailNorm_(email); var hasil = null;
  objs_('Pejabat').forEach(function (p) { if (emailNorm_(p.Email) === email && p.Status !== 'Nonaktif' && pejabatBerlaku_(p)) hasil = hasil || p; });
  return hasil;
}
function pejabatBerlaku_(p, tgl) {
  var t = tgl || hariIni_();
  if (p.Tanggal_Mulai && str_(p.Tanggal_Mulai).slice(0, 10) > t) return false;
  if (p.Tanggal_Selesai && str_(p.Tanggal_Selesai).slice(0, 10) < t) return false;
  return true;
}
function unitById_(id) { return cari_('Unit_Kerja', id); }
function jenisById_(id) { return cari_('Jenis_Surat', id); }
function klasById_(kode) { return cari_('Klasifikasi_Arsip', kode); }
function namaPengguna_(email) { var u = penggunaByEmail_(email); return u ? u.Nama : (email === 'darurat' ? 'Akses Darurat' : email); }
