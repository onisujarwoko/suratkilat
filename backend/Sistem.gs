/**
 * Sistem.gs — setupAppEnvironment() (sekali jalan, aman diulang), trigger terjadwal (backup harian,
 * pengingat disposisi, keep-warm & antrean email), warmup cache, status sistem, dan fungsi editor.
 */
var FOLDER_STRUKTUR = [
  ['FOLDER_TEMPLATE', '📂 Master Template'], ['FOLDER_KOP', '🔒 Kop & Spesimen'], ['FOLDER_ARSIP_KELUAR', '📂 Arsip Surat Keluar'],
  ['FOLDER_SCAN_MASUK', '📂 Scan Surat Masuk'], ['FOLDER_RAHASIA', '🔒 Arsip Rahasia'], ['FOLDER_BUKTI', '📂 Bukti Ekspedisi'],
  ['FOLDER_BACKUP', '🗄️ Backup'], ['FOLDER_DRAF', '⏳ Draf Sementara']
];

function cariAtauBuatFolder_(induk, nama) { var it = induk.getFoldersByName(nama); return it.hasNext() ? it.next() : induk.createFolder(nama); }

/** Jalankan SEKALI dari editor. Bila dijalankan ulang: tidak menduplikasi, rahasia tidak ditimpa. */
function setupAppEnvironment() {
  Logger.log('🚀 Memulai setup ' + APP_NAME + ' v' + APP_VERSION + ' …');
  var akar, rootId = prop_('ROOT_FOLDER_ID');
  if (rootId) { try { akar = DriveApp.getFolderById(rootId); } catch (e) { akar = null; } }
  if (!akar) akar = cariAtauBuatFolder_(DriveApp.getRootFolder(), '📁 ' + APP_NAME);
  var ids = { ROOT_FOLDER_ID: akar.getId() };
  FOLDER_STRUKTUR.forEach(function (f) {
    var ada = prop_(f[0]), folder = null;
    if (ada) { try { folder = DriveApp.getFolderById(ada); } catch (e) { folder = null; } }
    ids[f[0]] = (folder || cariAtauBuatFolder_(akar, f[1])).getId();
  });
  var ss = null, ssId = prop_('SPREADSHEET_ID');
  if (ssId) { try { ss = SpreadsheetApp.openById(ssId); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('🗃️ Database — ' + APP_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(akar);
    Logger.log('✅ Spreadsheet database dibuat');
  }
  ids.SPREADSHEET_ID = ss.getId();
  setProps_(ids);
  _SS = ss;
  ss.setSpreadsheetTimeZone(TZ);
  migrasiSkema();
  var bawaan = ss.getSheetByName('Sheet1') || ss.getSheetByName('Lembar1');
  if (bawaan && ss.getSheets().length > 1) ss.deleteSheet(bawaan);

  // Seed data awal (hanya bila sheet kosong)
  Object.keys(SEED).forEach(function (nama) {
    var sh = sh_(nama);
    if (sh.getLastRow() < 2) { sh.getRange(2, 1, SEED[nama].length, SEED[nama][0].length).setValues(SEED[nama].map(function (r) { return r.map(selAman_); })); Logger.log('✅ Data awal ' + nama); }
  });
  var cfg = sh_('Konfigurasi_Sistem');
  if (cfg.getLastRow() < 2) cfg.getRange(2, 1, PENGATURAN_BAWAAN.length, 3).setValues(PENGATURAN_BAWAAN.map(function (r) { return r.map(selAman_); }));
  var pemilik = '';
  try { pemilik = emailNorm_(Session.getEffectiveUser().getEmail()); } catch (e) { }
  var shU = sh_('Pengguna');
  if (pemilik && shU.getLastRow() < 2) { shU.appendRow([pemilik, 'Pemilik Aplikasi', 'superadmin', 'u-tu', 'Aktif', sekarang_()].map(selAman_)); Logger.log('✅ Superadmin pertama: ' + pemilik); }
  Object.keys(SKEMA).forEach(function (n) { bump_(n); });
  _TBL = {}; _CFG = null;

  // AppConfig: catatan baca-saja ID resource (Kelas B). Kode TIDAK membaca dari sini.
  var ac = sh_('AppConfig');
  if (ac.getLastRow() > 1) ac.getRange(2, 1, ac.getLastRow() - 1, 3).clearContent();
  var catatan = [['APP_VERSION', APP_VERSION, 'Versi backend'], ['SPREADSHEET_ID', ids.SPREADSHEET_ID, 'Database ini'], ['ROOT_FOLDER_ID', ids.ROOT_FOLDER_ID, 'Folder induk Drive'],
    ['CATATAN', 'Sumber kebenaran ada di Script Properties', 'Rahasia (sandi, token, PIN) TIDAK pernah ditulis di sheet ini'], ['SETUP_TERAKHIR', sekarang_(), '']];
  ac.getRange(2, 1, catatan.length, 3).setValues(catatan.map(function (r) { return r.map(selAman_); }));

  var sandiBaru = setupRahasia_();
  try { var n = buatTemplateContoh_(); if (n) Logger.log('✅ ' + n + ' template surat contoh dibuat di folder Master Template'); } catch (e) { Logger.log('⚠️ Template contoh gagal dibuat: ' + e.message + ' (bisa dibuat nanti dari menu Master Data → Template)'); }
  installTriggers();
  warmCaches_('setup');
  Logger.log('');
  Logger.log('✅ Setup selesai.');
  Logger.log('   Spreadsheet : ' + ss.getUrl());
  Logger.log('   Folder Drive: ' + akar.getUrl());
  if (!sandiBaru) Logger.log('   (Akses darurat sudah ada sebelumnya — sandi tidak diubah. Lupa? Jalankan resetAksesDarurat.)');
  Logger.log('   Langkah berikut: Deploy → Deployment baru → Aplikasi web (Jalankan sebagai: Saya, Akses: Siapa saja).');
}

// ============================================================ Trigger
function installTriggers() {
  var ada = {}; ScriptApp.getProjectTriggers().forEach(function (t) { ada[t.getHandlerFunction()] = t; });
  if (!ada.tugasHarian) ScriptApp.newTrigger('tugasHarian').timeBased().everyDays(1).atHour(7).inTimezone(TZ).create();
  if (!ada.tugasRutin) ScriptApp.newTrigger('tugasRutin').timeBased().everyMinutes(5).create();
  if (prop_('KEEP_WARM') !== 'off' && !ada.keepWarm) ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(1).create();
  if (prop_('KEEP_WARM') === 'off' && ada.keepWarm) ScriptApp.deleteTrigger(ada.keepWarm);
  Logger.log('✅ Trigger: tugasHarian (07.00), tugasRutin (5 menit)' + (prop_('KEEP_WARM') !== 'off' ? ', keepWarm (1 menit)' : ' — keepWarm dimatikan'));
}
/** Harian: pengingat disposisi + backup + bersihkan antrean & draf sementara. */
function tugasHarian() {
  try { pengingatDisposisi(); } catch (e) { console.error('pengingat: ' + e.message); }
  try { backupHarian_(); } catch (e) { console.error('backup: ' + e.message); }
  try { bersihkanAntrean_(); } catch (e) { console.error('antrean: ' + e.message); }
  try { var it = DriveApp.getFolderById(prop_('FOLDER_DRAF')).getFiles(), batas = Date.now() - 3600e3; while (it.hasNext()) { var f = it.next(); if (f.getDateCreated().getTime() < batas) f.setTrashed(true); } } catch (e) { }
}
/** Tiap 5 menit: kirim antrean email yang tertinggal + panaskan cache bila admin aktif. */
function tugasRutin() { try { kirimAntrean_(30, true); } catch (e) { console.error(e.message); } try { warmCaches_('worker'); } catch (e) { } }
/** Tiap 1 menit (bisa dimatikan): menjaga cache data tetap hangat. */
function keepWarm() { try { warmCaches_('tick'); } catch (e) { } try { if (!CacheService.getScriptCache().get('nq_kosong')) kirimAntrean_(15); } catch (e) { } }
function matikanKeepWarm() { setProp_('KEEP_WARM', 'off'); installTriggers(); Logger.log('keepWarm dimatikan.'); }
function nyalakanKeepWarm() { delProp_('KEEP_WARM'); installTriggers(); Logger.log('keepWarm dinyalakan.'); }

function warmCaches_(scope) {
  var c = CacheService.getScriptCache(), flag = 'warm_' + scope;
  if (scope !== 'setup' && c.get(flag)) return 'skip';
  c.put(flag, '1', scope === 'tick' ? 50 : scope === 'worker' ? 240 : 60);
  ['Konfigurasi_Sistem', 'Pengguna', 'Pejabat', 'Unit_Kerja', 'Jenis_Surat', 'Klasifikasi_Arsip', 'Master_Template'].forEach(function (n) { try { tbl_(n); } catch (e) { } });
  if (scope !== 'pub' && (scope === 'admin' || scope === 'setup' || c.get('adm_aktif') || scope === 'tick')) {
    ['Surat_Keluar', 'Surat_Masuk', 'Disposisi', 'Registri_Nomor', 'Konfigurasi_Penomoran', 'Ekspedisi', 'Versi_Surat'].forEach(function (n) { try { tbl_(n); } catch (e) { } });
    try { ringkasSistem_(); } catch (e) { }
  }
  c.put('warm_last', JSON.stringify({ at: sekarang_(), scope: scope }), 21600);
  return 'ok';
}

// ============================================================ Backup
function backupHarian_() {
  var folder = DriveApp.getFolderById(prop_('FOLDER_BACKUP')), nama = 'Backup ' + APP_NAME + ' ' + fmt_(new Date(), 'yyyy-MM-dd HHmm');
  DriveApp.getFileById(prop_('SPREADSHEET_ID')).makeCopy(nama, folder);
  var simpan = Number(pengaturan_('BACKUP_SIMPAN_HARI')) || 14, batas = Date.now() - simpan * 864e5, it = folder.getFiles(), dihapus = 0;
  while (it.hasNext()) { var f = it.next(); if (f.getDateCreated().getTime() < batas) { f.setTrashed(true); dihapus++; } }
  setProp_('BACKUP_TERAKHIR', sekarang_()); bump_('sys');
  return { nama: nama, dihapus: dihapus };
}
function apiSistemBackup_(ctx) { var r = backupHarian_(); audit_(ctx, 'BACKUP_MANUAL', r.nama, ''); return ok_(r, 'Backup dibuat: ' + r.nama); }

function apiSistemStatus_() {
  var c = CacheService.getScriptCache(), trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var antre = 0; try { var v = sh_('Antrean_Notif').getDataRange().getValues(); for (var i = 1; i < v.length; i++) if (v[i][5] === 'Menunggu' || v[i][5] === 'Gagal') antre++; } catch (e) { }
  var hangat = ['Surat_Keluar', 'Surat_Masuk', 'Pengguna', 'Master_Template'].map(function (n) { return { sheet: n, hangat: !!c.get('t_' + n + '_' + ver_(n)) }; });
  var ukuran = 0; try { ukuran = JSON.stringify(props_().getProperties()).length; } catch (e) { }
  var kuota = 0; try { kuota = MailApp.getRemainingDailyQuota(); } catch (e) { }
  return ok_({ versi: APP_VERSION, trigger: trig, keepWarm: prop_('KEEP_WARM') !== 'off', antreanEmail: antre, kuotaEmail: kuota, cache: hangat,
    warmTerakhir: jsonAman_(c.get('warm_last'), null), scriptPropsByte: ukuran, backupTerakhir: prop_('BACKUP_TERAKHIR'),
    spreadsheet: 'https://docs.google.com/spreadsheets/d/' + prop_('SPREADSHEET_ID'), folder: 'https://drive.google.com/drive/folders/' + prop_('ROOT_FOLDER_ID') });
}

/** Fungsi editor: ringkasan kesehatan performa. */
function cekPerforma() { Logger.log(JSON.stringify(apiSistemStatus_().data, null, 2)); }
