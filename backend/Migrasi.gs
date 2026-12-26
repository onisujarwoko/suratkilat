/**
 * Migrasi.gs — (1) migrasiSkema(): menambah sheet/kolom yang belum ada tanpa menyentuh data (aman diulang).
 * (2) Import data dari spreadsheet LAMA (hanya dibaca): baca berdasarkan NAMA kolom, upsert per kunci alami,
 * dry-run (Pindai) dulu, delta sync aman diulang, keputusan di app baru tidak ditimpa kecuali opsi "timpa".
 */
function migrasiSkema() {
  var ss = ss_(), log = [];
  Object.keys(SKEMA).forEach(function (nama) {
    var kolom = SKEMA[nama], sh = ss.getSheetByName(nama);
    if (!sh) {
      sh = ss.insertSheet(nama);
      sh.getRange(1, 1, 1, kolom.length).setValues([kolom]).setFontWeight('bold').setBackground('#1D5BBF').setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
      sh.getRange(2, 1, Math.max(1, sh.getMaxRows() - 1), kolom.length).setNumberFormat('@');
      log.push('+ sheet ' + nama);
      return;
    }
    var ada = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    var kurang = kolom.filter(function (k) { return ada.indexOf(k) < 0; });
    if (kurang.length) {
      var mulai = ada.filter(String).length + 1;
      sh.getRange(1, mulai, 1, kurang.length).setValues([kurang]).setFontWeight('bold').setBackground('#1D5BBF').setFontColor('#FFFFFF');
      sh.getRange(2, mulai, Math.max(1, sh.getMaxRows() - 1), kurang.length).setNumberFormat('@');
      log.push('+ kolom ' + nama + ': ' + kurang.join(', '));
    }
  });
  Object.keys(SKEMA).forEach(function (n) { bump_(n); });
  Logger.log(log.length ? log.join('\n') : 'Skema sudah lengkap.');
  return log;
}

// ============================================================ Import dari spreadsheet lama
var MIGRASI_URUTAN = ['Klasifikasi_Arsip', 'Unit_Kerja', 'Jenis_Surat', 'Pejabat', 'Pengguna', 'Konfigurasi_Penomoran', 'Registri_Nomor', 'Surat_Keluar', 'Surat_Masuk', 'Disposisi', 'Ekspedisi', 'Log_Audit'];
var MIGRASI_NAMA_SUMBER = {
  Surat_Keluar: ['surat keluar', 'suratkeluar', 'agenda keluar', 'keluar'], Surat_Masuk: ['surat masuk', 'suratmasuk', 'agenda masuk', 'masuk'],
  Pengguna: ['users', 'user', 'pengguna'], Pejabat: ['pejabat', 'penandatangan'], Unit_Kerja: ['unit kerja', 'unit', 'bagian'],
  Klasifikasi_Arsip: ['klasifikasi arsip', 'klasifikasi', 'kode arsip'], Jenis_Surat: ['jenis surat', 'jenis'], Log_Audit: ['log audit', 'log', 'audit']
};
/** Nama kolom lama (dinormalisasi: huruf kecil tanpa simbol) → kolom baru. */
var MIGRASI_ALIAS = {
  Surat_Keluar: { nomorsurat: 'Nomor_Surat', nosurat: 'Nomor_Surat', nomor: 'Nomor_Surat', tanggalsurat: 'Tanggal', tgl: 'Tanggal', tglsurat: 'Tanggal', hal: 'Perihal', perihalsurat: 'Perihal',
    kepada: 'Tujuan', penerima: 'Tujuan', yth: 'Tujuan', sifat: 'Klasifikasi_Keamanan', klasifikasi: 'Klasifikasi_Keamanan', kodearsip: 'Kode_Klasifikasi', pembuat: 'Pemohon_Email', email: 'Pemohon_Email', filepdf: 'ID_PDF_Drive', pdf: 'ID_PDF_Drive', iddrive: 'ID_PDF_Drive' },
  Surat_Masuk: { noagenda: 'Nomor_Agenda', nomoragenda: 'Nomor_Agenda', agenda: 'Nomor_Agenda', tglterima: 'Tanggal_Terima', tanggalditerima: 'Tanggal_Terima', diterima: 'Tanggal_Terima',
    tglsurat: 'Tanggal_Surat', tanggalsurat: 'Tanggal_Surat', asal: 'Asal_Instansi', pengirim: 'Asal_Instansi', instansi: 'Asal_Instansi', dari: 'Asal_Instansi',
    nomorsurat: 'Nomor_Surat_Asal', nosurat: 'Nomor_Surat_Asal', hal: 'Perihal', sifat: 'Klasifikasi_Keamanan', klasifikasi: 'Klasifikasi_Keamanan', kodearsip: 'Kode_Klasifikasi', scan: 'ID_Scan_Drive', file: 'ID_Scan_Drive' },
  Pengguna: { role: 'Peran', level: 'Peran', name: 'Nama', unit: 'ID_Unit' },
  Pejabat: { name: 'Nama', jabatannya: 'Jabatan', nidn: 'NIP' }
};
function normKolom_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function normKlas_(v) { var s = normKolom_(v); return s === 'sangatrahasia' ? 'Sangat Rahasia' : s === 'rahasia' ? 'Rahasia' : s === 'terbatas' ? 'Terbatas' : 'Biasa'; }
function normPeranImpor_(v) { var s = normKolom_(v); if (/super|admin|sekretaris|tatausaha|tu$/.test(s)) return 'superadmin'; if (/approver|pimpinan|kepala|rektor|direktur|ketua|dekan|pejabat/.test(s)) return 'approver'; return 'pemohon'; }
function normStatusSK_(v) { var s = String(v || '').trim(); var cocok = STATUS_SK.filter(function (x) { return x.toLowerCase() === s.toLowerCase(); })[0]; return cocok || (s ? (/batal/i.test(s) ? 'Dibatalkan' : /kirim/i.test(s) ? 'Dikirim' : /setuju|ttd|tanda/i.test(s) ? 'Ditandatangani' : 'Diarsipkan') : 'Diarsipkan'); }
function tglImpor_(v, jam) { if (!v) return ''; var d = keTanggal_(v); return d ? fmt_(d, jam ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd') : str_(v); }

function bukaSumber_(idAtauUrl) {
  var m = String(idAtauUrl || '').match(/\/d\/([A-Za-z0-9_-]{20,})/), id = m ? m[1] : String(idAtauUrl || '').trim();
  if (!id) tolak_('Tempel URL atau ID spreadsheet lama.');
  if (id === prop_('SPREADSHEET_ID')) tolak_('Itu spreadsheet aplikasi baru. Tempel spreadsheet aplikasi LAMA.');
  try { return SpreadsheetApp.openById(id); } catch (e) { tolak_('Spreadsheet tidak bisa dibuka. Pastikan ID benar & dapat diakses akun pemilik aplikasi.'); }
}
function bacaSumber_(ss, target) {
  var calon = [target, target.replace(/_/g, ' ')].concat(MIGRASI_NAMA_SUMBER[target] || []), sh = null;
  ss.getSheets().some(function (s) { var n = normKolom_(s.getName()); if (calon.some(function (c) { return normKolom_(c) === n; })) { sh = s; return true; } });
  if (!sh) return null;
  var v = sh.getDataRange().getValues(); if (v.length <= 1) return { nama: sh.getName(), baris: [] };
  var alias = MIGRASI_ALIAS[target] || {}, kolomBaru = SKEMA[target], petaKolom = {};
  kolomBaru.forEach(function (k) { petaKolom[normKolom_(k)] = k; });
  var h = v[0].map(function (x) { var n = normKolom_(x); return petaKolom[n] || alias[n] || ''; });
  return { nama: sh.getName(), baris: v.slice(1).filter(function (r) { return r.join('') !== ''; }).map(function (r) { var o = {}; h.forEach(function (k, i) { if (k && o[k] === undefined) o[k] = r[i] instanceof Date ? r[i] : r[i]; }); return o; }) };
}

/** Transformasi baris sumber + fungsi kunci per sheet. */
function rencanaImpor_(target, rows, peringatan) {
  var k = function (o) { return str_(o[KUNCI[target]]); }, upd = [], urutkan = '';
  rows.forEach(function (o) {
    Object.keys(o).forEach(function (c) { if (o[c] instanceof Date) o[c] = tglImpor_(o[c], /Pada|Waktu/.test(c)); });
    if (o.Email !== undefined) o.Email = emailNorm_(o.Email);
    if (o.Klasifikasi_Keamanan !== undefined || target === 'Surat_Keluar' || target === 'Surat_Masuk') o.Klasifikasi_Keamanan = normKlas_(o.Klasifikasi_Keamanan);
  });
  switch (target) {
    case 'Klasifikasi_Arsip': rows.forEach(function (o) { o.Kode_Klasifikasi = str_(o.Kode_Klasifikasi).toUpperCase(); }); upd = ['Uraian', 'Masa_Retensi_Aktif_Tahun', 'Nasib_Akhir']; break;
    case 'Unit_Kerja': k = function (o) { return str_(o.Kode_Unit).toUpperCase(); }; rows.forEach(function (o) { o.Kode_Unit = str_(o.Kode_Unit).toUpperCase(); o.ID_Unit = o.ID_Unit || 'u-' + o.Kode_Unit.toLowerCase(); o.Status = o.Status || 'Aktif'; }); upd = ['Nama_Unit']; break;
    case 'Jenis_Surat': k = function (o) { return str_(o.Kode_Jenis).toUpperCase(); }; rows.forEach(function (o) { o.Kode_Jenis = str_(o.Kode_Jenis).toUpperCase(); o.ID_Jenis = o.ID_Jenis || 'j-' + o.Kode_Jenis.toLowerCase(); o.Status = o.Status || 'Aktif'; o.Perlu_TTE_Tersertifikasi = o.Perlu_TTE_Tersertifikasi || 'Tidak'; }); upd = ['Nama_Jenis']; break;
    case 'Pejabat': k = function (o) { return o.ID_Pejabat ? str_(o.ID_Pejabat) : (emailNorm_(o.Email) + '|' + normKolom_(o.Nama)); };
      rows.forEach(function (o) { o.Email = emailNorm_(o.Email); o.ID_Pejabat = o.ID_Pejabat || 'pj-' + sha256Hex_(o.Email + '|' + normKolom_(o.Nama)).slice(0, 12); o.Status = o.Status || 'Aktif'; o.Hash_PIN = ''; o.Salt = ''; });
      k = function (o) { return str_(o.ID_Pejabat); }; upd = ['Jabatan', 'NIP', 'Tanggal_Selesai', 'Status']; break;
    case 'Pengguna': rows.forEach(function (o) { o.Peran = normPeranImpor_(o.Peran); o.Status = /non|blok|tidak/i.test(str_(o.Status)) ? 'Nonaktif' : 'Aktif'; o.Dibuat_Pada = o.Dibuat_Pada || sekarang_(); });
      rows = rows.filter(function (o) { if (o.Email === 'darurat' || !emailValid_(o.Email)) { peringatan.push('Pengguna dilewati (email tidak valid): ' + o.Email); return false; } return true; }); upd = []; break;
    case 'Registri_Nomor': rows.forEach(function (o) { o.Status = /batal/i.test(str_(o.Status)) ? 'Dibatalkan' : 'Terpakai'; }); upd = ['Status', 'Alasan_Batal']; break;
    case 'Surat_Keluar':
      rows.forEach(function (o) {
        if (!o.ID_Surat && o.Nomor_Surat) o.ID_Surat = 'imp-' + sha256Hex_(str_(o.Nomor_Surat)).slice(0, 14);
        o.Status = normStatusSK_(o.Status); o.Pemohon_Email = emailNorm_(o.Pemohon_Email); o.Jenis_TTE = o.Jenis_TTE || 'Internal';
        o.Dibuat_Pada = o.Dibuat_Pada || (o.Tanggal ? o.Tanggal + ' 00:00:00' : sekarang_()); o.Diubah_Pada = o.Diubah_Pada || o.Dibuat_Pada; o.Versi = o.Versi || 1;
        if (!o.Tanggal_Jatuh_Retensi && o.Tanggal && klasById_(o.Kode_Klasifikasi)) o.Tanggal_Jatuh_Retensi = tambahTahun_(o.Tanggal, klasById_(o.Kode_Klasifikasi).Masa_Retensi_Aktif_Tahun);
      });
      upd = ['Status', 'ID_PDF_Drive']; break;
    case 'Surat_Masuk':
      rows.forEach(function (o) {
        if (!o.ID_SuratMasuk) o.ID_SuratMasuk = 'imp-' + sha256Hex_(str_(o.Nomor_Agenda) + '|' + str_(o.Nomor_Surat_Asal) + '|' + str_(o.Asal_Instansi)).slice(0, 14);
        o.Status = STATUS_SM.indexOf(o.Status) >= 0 ? o.Status : 'Diarsipkan'; o.Diinput_Oleh = emailNorm_(o.Diinput_Oleh) || 'impor'; o.Dibuat_Pada = o.Dibuat_Pada || (o.Tanggal_Terima ? o.Tanggal_Terima + ' 00:00:00' : sekarang_());
        if (!o.Tanggal_Jatuh_Retensi && o.Tanggal_Terima && klasById_(o.Kode_Klasifikasi)) o.Tanggal_Jatuh_Retensi = tambahTahun_(o.Tanggal_Terima, klasById_(o.Kode_Klasifikasi).Masa_Retensi_Aktif_Tahun);
      });
      upd = ['Status']; break;
    case 'Disposisi': rows.forEach(function (o) { o.Dari = emailNorm_(o.Dari); o.Kepada = emailNorm_(o.Kepada); o.Status_Tindak_Lanjut = STATUS_TL.indexOf(o.Status_Tindak_Lanjut) >= 0 ? o.Status_Tindak_Lanjut : 'Belum'; }); upd = ['Status_Tindak_Lanjut', 'Catatan', 'Waktu_Selesai']; break;
    case 'Log_Audit': k = function (o) { return [str_(o.Waktu), emailNorm_(o.Email), str_(o.Aksi), str_(o.ID_Terkait)].join('|'); }; urutkan = 'Waktu'; upd = []; break;
  }
  return { rows: rows, key: k, updatable: upd, sortBy: urutkan };
}

function upsertRencana_(target, plan, dryRun, timpa) {
  var sh = sh_(target), values = sh.getDataRange().getValues().map(function (r) { return r.map(normSel_); }), h = values[0].map(String);
  var indeks = {};
  for (var r = 1; r < values.length; r++) { var o = {}; h.forEach(function (k, i) { o[k] = values[r][i]; }); var kk = plan.key(o); if (kk) indeks[kk] = r; }
  var res = { sumber: plan.rows.length, ditambah: 0, diperbarui: 0, dilewati: 0 }, baru = [], lihat = {}, ubah = false;
  var bolehUbah = timpa ? h.filter(function (x) { return x !== KUNCI[target]; }) : plan.updatable;
  plan.rows.forEach(function (src) {
    var k = plan.key(src);
    if (!k || lihat[k]) { res.dilewati++; return; } lihat[k] = true;
    if (indeks[k] !== undefined) {
      var row = values[indeks[k]], berubah = false;
      bolehUbah.forEach(function (f) { var i = h.indexOf(f); if (i < 0 || src[f] === undefined || src[f] === '') return; if (str_(row[i]) !== str_(src[f])) { row[i] = src[f]; berubah = true; } });
      if (berubah) { res.diperbarui++; ubah = true; } else res.dilewati++;
    } else { baru.push(h.map(function (f) { return src[f] !== undefined ? src[f] : ''; })); res.ditambah++; }
  });
  if (!dryRun && (ubah || baru.length)) {
    if (ubah || plan.sortBy) {
      var semua = values.slice(1).concat(baru);
      if (plan.sortBy) { var si = h.indexOf(plan.sortBy); semua.sort(function (a, b) { return str_(a[si]) < str_(b[si]) ? -1 : 1; }); }
      if (semua.length) sh.getRange(2, 1, semua.length, h.length).setValues(semua.map(function (x) { return x.map(selAman_); }));
    } else sh.getRange(values.length + 1, 1, baru.length, h.length).setValues(baru.map(function (x) { return x.map(selAman_); }));
    lupakan_(target);
  }
  return { hasil: res, baru: baru, h: h };
}

function apiMigrasiJalankan_(ctx, d) {
  var ss = bukaSumber_(d.sumber), dryRun = d.dryRun !== false, pilih = d.sheets && d.sheets.length ? d.sheets : MIGRASI_URUTAN.filter(function (x) { return x !== 'Log_Audit'; });
  var laporan = {}, peringatan = [];
  var jalan = function () {
    MIGRASI_URUTAN.forEach(function (target) {
      if (pilih.indexOf(target) < 0) return;
      var src = bacaSumber_(ss, target);
      if (!src) { laporan[target] = { sumber: 0, ditambah: 0, diperbarui: 0, dilewati: 0, catatan: 'sheet tidak ada di sumber' }; return; }
      var kunciLihat = {}, ganda = 0;
      var plan = rencanaImpor_(target, src.baris, peringatan);
      plan.rows.forEach(function (o) { var k = plan.key(o); if (k && kunciLihat[k]) ganda++; kunciLihat[k] = 1; });
      if (ganda) peringatan.push(target + ': ' + ganda + ' baris dengan kunci ganda di sumber (yang pertama dipakai).');
      var u = upsertRencana_(target, plan, dryRun, !!d.timpa);
      u.hasil.sheetSumber = src.nama; laporan[target] = u.hasil;
      if (target === 'Surat_Keluar' && !dryRun) {
        var reg = {}; objs_('Registri_Nomor').forEach(function (r) { reg[str_(r.Nomor_Surat)] = 1; });
        var tambahReg = plan.rows.filter(function (o) { return o.Nomor_Surat && !reg[str_(o.Nomor_Surat)]; }).map(function (o) {
          return { Nomor_Surat: o.Nomor_Surat, ID_Surat: o.ID_Surat, Status: o.Status === 'Dibatalkan' ? 'Dibatalkan' : 'Terpakai', Waktu: (o.Tanggal || sekarang_()) + (String(o.Tanggal || '').length === 10 ? ' 00:00:00' : ''), Alasan_Batal: o.Alasan_Batal || '' };
        });
        if (tambahReg.length) { tambahBanyak_('Registri_Nomor', tambahReg); peringatan.push(tambahReg.length + ' nomor surat lama didaftarkan ke Registri_Nomor (tidak akan dipakai ulang). Sesuaikan "Nomor terakhir" di Master Data → Penomoran bila perlu.'); }
      }
      if (target === 'Disposisi') {
        var adaSM = {}; objs_('Surat_Masuk').forEach(function (m) { adaSM[m.ID_SuratMasuk] = 1; });
        var yatim = plan.rows.filter(function (o) { return !adaSM[o.ID_SuratMasuk]; }).length;
        if (yatim) peringatan.push('Disposisi: ' + yatim + ' baris merujuk surat masuk yang tidak ada (yatim).');
      }
    });
  };
  if (dryRun) jalan(); else dalamKunci_(jalan, 30000);
  if (!dryRun) { Object.keys(SKEMA).forEach(function (n) { bump_(n); }); bump_('sys'); _TBL = {}; audit_(ctx, 'IMPORT_RUN', ss.getName(), JSON.stringify(laporan).slice(0, 450)); }
  return ok_({ sumber: { nama: ss.getName(), id: ss.getId() }, dryRun: dryRun, laporan: laporan, peringatan: peringatan },
    dryRun ? 'Pindai selesai — belum ada data yang ditulis.' : 'Import selesai.');
}
