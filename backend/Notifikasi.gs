/**
 * Notifikasi.gs — Pengiriman antrean email (digest per penerima) di luar jalur respons,
 * pengingat & eskalasi disposisi (sekali kirim per tahap), pembersihan antrean lama.
 */
function apiDrain_() { return ok_(kirimAntrean_(15)); }

/** Ambil maks. n job di bawah kunci singkat, kirim di luar kunci, tulis hasil. */
function kirimAntrean_(maks, paksa) {
  var c = CacheService.getScriptCache();
  if (!paksa && c.get('nq_kosong')) return { terkirim: 0, left: 0 };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return { terkirim: 0, left: -1 };
  var sh, v, ambil = [];
  try {
    sh = sh_('Antrean_Notif'); v = sh.getDataRange().getValues();
    for (var i = 1; i < v.length && ambil.length < maks; i++) if (v[i][5] === 'Menunggu' || (v[i][5] === 'Gagal' && Number(v[i][6]) < 3)) ambil.push(i);
    if (!ambil.length) { c.put('nq_kosong', '1', 600); return { terkirim: 0, left: 0 }; }
    ambil.forEach(function (i) { sh.getRange(i + 1, 6).setValue('Proses'); });
  } finally { lock.releaseLock(); }
  var grup = {};
  ambil.forEach(function (i) { var k = String(v[i][2]); (grup[k] = grup[k] || []).push(i); });
  var hasil = {}, kuota = 0;
  try { kuota = MailApp.getRemainingDailyQuota(); } catch (e) { kuota = 0; }
  Object.keys(grup).forEach(function (ke) {
    var idx = grup[ke];
    if (kuota < 1) { idx.forEach(function (i) { hasil[i] = ['Menunggu', Number(v[i][6]) || 0, '']; }); return; }
    try {
      var subjek = idx.length === 1 ? v[idx[0]][3] : '[SuratKilat] ' + idx.length + ' pemberitahuan baru';
      var isi = idx.length === 1 ? v[idx[0]][4] : idx.map(function (i) { return v[i][4]; }).join('<div style="height:14px"></div>');
      MailApp.sendEmail({ to: ke, subject: String(subjek), htmlBody: String(isi), name: APP_NAME + ' · ' + pengaturan_('INSTITUSI_SINGKAT') });
      kuota--;
      idx.forEach(function (i) { hasil[i] = ['Terkirim', (Number(v[i][6]) || 0) + 1, sekarang_()]; });
    } catch (e) {
      console.error('kirim email ' + ke + ': ' + e.message);
      idx.forEach(function (i) { hasil[i] = ['Gagal', (Number(v[i][6]) || 0) + 1, '']; });
    }
  });
  Object.keys(hasil).forEach(function (i) { sh.getRange(Number(i) + 1, 6, 1, 3).setValues([hasil[i]]); });
  var sisa = 0;
  for (var j = 1; j < v.length; j++) if (v[j][5] === 'Menunggu' && !hasil[j]) sisa++;
  if (!sisa && Object.keys(hasil).every(function (i) { return hasil[i][0] === 'Terkirim'; })) c.put('nq_kosong', '1', 600);
  return { terkirim: ambil.length, left: sisa };
}

/** Trigger harian (07.00): pengingat H-n dan eskalasi bila lewat batas — masing-masing dikirim sekali. */
function pengingatDisposisi() {
  _AUDIT = []; _NQ = [];
  var hari = hariIni_(), n = Number(pengaturan_('PENGINGAT_DISPOSISI_HARI')) || 1, patch = {}, masuk = {};
  objs_('Surat_Masuk').forEach(function (m) { masuk[m.ID_SuratMasuk] = m; });
  objs_('Disposisi').forEach(function (x) {
    if (x.Status_Tindak_Lanjut === 'Selesai' || !x.Batas_Waktu) return;
    var sisa = selisihHari_(x.Batas_Waktu, hari), tanda = str_(x.Pengingat), m = masuk[x.ID_SuratMasuk] || {};
    var baris = [['No. Agenda', m.Nomor_Agenda || '-'], ['Perihal', perihalUmum_(m.Perihal, m.Klasifikasi_Keamanan)], ['Batas waktu', deTanggalId(x.Batas_Waktu)]];
    if (sisa < 0 && tanda.indexOf('L') < 0) {
      antreNotif_(x.Kepada, '[SuratKilat] Disposisi TERLAMBAT: ' + (m.Nomor_Agenda || ''), emailHtml_('Disposisi melewati batas waktu', baris, tautanApp_('#/disposisi'), 'Tindak Lanjuti'));
      antreNotif_(x.Dari, '[SuratKilat] Eskalasi: disposisi terlambat (' + namaPengguna_(x.Kepada) + ')', emailHtml_('Eskalasi disposisi terlambat', baris.concat([['Penerima', namaPengguna_(x.Kepada)]]), tautanApp_('#/masuk/' + x.ID_SuratMasuk), 'Lihat'));
      patch[x.ID_Disposisi] = { Pengingat: (tanda ? tanda + ',' : '') + 'L' };
    } else if (sisa >= 0 && sisa <= n && tanda.indexOf('H') < 0) {
      antreNotif_(x.Kepada, '[SuratKilat] Pengingat disposisi: ' + (m.Nomor_Agenda || ''), emailHtml_('Batas waktu disposisi ' + (sisa === 0 ? 'hari ini' : sisa + ' hari lagi'), baris, tautanApp_('#/disposisi'), 'Tindak Lanjuti'));
      patch[x.ID_Disposisi] = { Pengingat: (tanda ? tanda + ',' : '') + 'H' };
    }
  });
  ubahBanyak_('Disposisi', patch);
  flushNotif_();
  kirimAntrean_(40, true);
  Logger.log('Pengingat disposisi: ' + Object.keys(patch).length + ' dikirim.');
}

/** Hapus baris antrean terkirim yang lebih tua dari 7 hari (dari atas, satu kali deleteRows per blok). */
function bersihkanAntrean_() {
  var sh = sh_('Antrean_Notif'), v = sh.getDataRange().getValues(), batas = fmt_(new Date(Date.now() - 7 * 864e5)), n = 0;
  var macet = []; for (var k = 1; k < v.length; k++) if (v[k][5] === 'Proses') macet.push(k);
  if (macet.length) { macet.forEach(function (k) { sh.getRange(k + 1, 6).setValue('Gagal'); }); CacheService.getScriptCache().remove('nq_kosong'); return 0; }  // dicoba ulang, hapus di putaran berikutnya
  for (var i = 1; i < v.length; i++) { if (v[i][5] === 'Terkirim' && str_(normSel_(v[i][1])) < batas) n++; else break; }
  if (n) dalamKunci_(function () { sh.deleteRows(2, n); });
  return n;
}
