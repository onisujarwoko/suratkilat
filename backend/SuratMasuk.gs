/**
 * SuratMasuk.gs — Pencatatan surat masuk (scan ke Drive, nomor agenda otomatis, retensi),
 * disposisi pimpinan (banyak penerima, instruksi, batas waktu) dan tindak lanjut penerima.
 */
var MIME_UNGGAH = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Simpan unggahan base64 ke folder Drive → File. Validasi jenis & ukuran di server. */
function simpanUnggahan_(berkas, folder, namaDasar) {
  if (!berkas || !berkas.b64) return null;
  var mime = str_(berkas.mime).toLowerCase();
  if (!MIME_UNGGAH[mime]) tolak_('Jenis berkas tidak didukung. Gunakan PDF, JPG, PNG, atau WEBP.');
  var bytes = Utilities.base64Decode(String(berkas.b64).replace(/^data:[^,]+,/, ''));
  var maks = (Number(pengaturan_('MAKS_UNGGAH_MB')) || 10) * 1024 * 1024;
  if (bytes.length > maks) tolak_('Ukuran berkas melebihi ' + pengaturan_('MAKS_UNGGAH_MB') + ' MB.');
  var nama = (bersih_(namaDasar, 120) || 'berkas').replace(/[\/\\:*?"<>|]/g, '-') + '.' + MIME_UNGGAH[mime];
  return folder.createFile(Utilities.newBlob(bytes, mime, nama));
}

function disposisiSurat_(idMasuk) { return objs_('Disposisi').filter(function (x) { return x.ID_SuratMasuk === idMasuk; }); }

function aksesMasuk_(ctx, m, dispo) {
  var kls = m.Klasifikasi_Keamanan || 'Biasa', r = ctx.role, e = emailNorm_(ctx.email);
  dispo = dispo || disposisiSurat_(m.ID_SuratMasuk);
  var terkait = emailNorm_(m.Diinput_Oleh) === e || dispo.some(function (x) { return emailNorm_(x.Kepada) === e || emailNorm_(x.Dari) === e; });
  var semua = { daftar: true, lihat: true, isi: true, unduh: true, terkait: terkait };
  if (kls === 'Biasa' || kls === 'Terbatas') return r !== 'pemohon' || terkait ? semua : { daftar: false };
  if (kls === 'Rahasia') { if (r !== 'pemohon') return semua; return terkait ? { daftar: true, lihat: true, isi: true, unduh: false, terkait: true } : { daftar: false }; }
  if (r === 'approver' || terkait && r === 'superadmin') return semua;
  if (terkait) return { daftar: true, lihat: true, isi: true, unduh: false, terkait: true };
  if (r === 'superadmin') return { daftar: true, lihat: false, isi: false, unduh: false };
  return { daftar: false };
}

function ringkasMasuk_(m, a, dispo) {
  var tertutup = !a.lihat, now = hariIni_();
  var aktif = dispo.filter(function (x) { return x.Status_Tindak_Lanjut !== 'Selesai'; });
  return {
    t: 'M', id: m.ID_SuratMasuk, nomor: m.Nomor_Agenda, nomorAsal: tertutup ? '' : m.Nomor_Surat_Asal, tanggal: str_(m.Tanggal_Terima).slice(0, 10),
    tanggalSurat: str_(m.Tanggal_Surat).slice(0, 10), asal: tertutup ? '•••' : m.Asal_Instansi, perihal: tertutup ? '••• Dokumen ' + m.Klasifikasi_Keamanan : m.Perihal,
    kodeKlas: m.Kode_Klasifikasi, klas: m.Klasifikasi_Keamanan || 'Biasa', status: m.Status, input: m.Diinput_Oleh, dibuat: m.Dibuat_Pada,
    retensi: str_(m.Tanggal_Jatuh_Retensi).slice(0, 10), adaScan: !!m.ID_Scan_Drive, jmlDispo: dispo.length,
    dispoAktif: aktif.length, terlambat: aktif.filter(function (x) { return x.Batas_Waktu && str_(x.Batas_Waktu).slice(0, 10) < now; }).length,
    akses: { isi: !!a.isi, unduh: !!a.unduh, tertutup: tertutup }
  };
}

function apiMasukList_(ctx, d) {
  var th = String(d.tahun || ''), semuaDispo = {}, out = [];
  objs_('Disposisi').forEach(function (x) { (semuaDispo[x.ID_SuratMasuk] = semuaDispo[x.ID_SuratMasuk] || []).push(x); });
  objs_('Surat_Masuk').forEach(function (m) {
    if (th && str_(m.Tanggal_Terima).slice(0, 4) !== th) return;
    var dp = semuaDispo[m.ID_SuratMasuk] || [], a = aksesMasuk_(ctx, m, dp);
    if (a.daftar) out.push(ringkasMasuk_(m, a, dp));
  });
  out.sort(function (x, y) { return str_(y.dibuat) < str_(x.dibuat) ? -1 : 1; });
  return ok_(out);
}

function ringkasDispo_(x, m) {
  return { id: x.ID_Disposisi, idMasuk: x.ID_SuratMasuk, dari: x.Dari, dariNama: namaPengguna_(x.Dari), kepada: x.Kepada, kepadaNama: namaPengguna_(x.Kepada),
    instruksi: x.Instruksi, batas: str_(x.Batas_Waktu).slice(0, 10), status: x.Status_Tindak_Lanjut || 'Belum', catatan: x.Catatan, selesai: x.Waktu_Selesai, dibuat: x.Dibuat_Pada,
    nomorAgenda: m ? m.Nomor_Agenda : '', perihal: m ? m.Perihal : '', asal: m ? m.Asal_Instansi : '', klas: m ? m.Klasifikasi_Keamanan : '' };
}

function apiMasukGet_(ctx, d) {
  var m = cari_('Surat_Masuk', d.id); if (!m) return fail_('Surat masuk tidak ditemukan.');
  var dp = disposisiSurat_(m.ID_SuratMasuk), a = aksesMasuk_(ctx, m, dp);
  if (!a.daftar) return fail_('Anda tidak memiliki akses ke surat ini.', { code: 'FORBIDDEN' });
  var r = ringkasMasuk_(m, a, dp);
  r.disposisi = a.lihat ? dp.map(function (x) { return ringkasDispo_(x, null); }) : [];
  r.bolehDisposisi = ctx.role === 'approver' && a.lihat && m.Status !== 'Diarsipkan';
  if (a.lihat && str_(m.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0) audit_(ctx, 'LIHAT_SURAT_RAHASIA', m.ID_SuratMasuk, m.Nomor_Agenda);
  return ok_(r);
}

function apiMasukSimpan_(ctx, d) {
  var id = str_(d.id), lama = id ? cari_('Surat_Masuk', id) : null;
  if (id && !lama) return fail_('Surat masuk tidak ditemukan.');
  var klas = KLASIFIKASI.indexOf(d.klasifikasi) >= 0 ? d.klasifikasi : 'Biasa';
  var p = {
    Tanggal_Terima: str_(d.tanggalTerima || hariIni_()).slice(0, 10), Tanggal_Surat: str_(d.tanggalSurat).slice(0, 10),
    Asal_Instansi: bersih_(d.asal, 200), Nomor_Surat_Asal: bersih_(d.nomorAsal, 120), Perihal: bersih_(d.perihal, 300),
    Kode_Klasifikasi: str_(d.kodeKlasifikasi), Klasifikasi_Keamanan: klas
  };
  if (!p.Asal_Instansi || !p.Perihal) return fail_('Asal instansi dan perihal wajib diisi.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.Tanggal_Terima)) return fail_('Tanggal terima tidak valid.');
  if (p.Tanggal_Surat && !/^\d{4}-\d{2}-\d{2}$/.test(p.Tanggal_Surat)) return fail_('Tanggal surat tidak valid.');
  var klasArsip = klasById_(p.Kode_Klasifikasi); if (!klasArsip) return fail_('Pilih kode klasifikasi arsip.');
  p.Tanggal_Jatuh_Retensi = tambahTahun_(p.Tanggal_Terima, Number(klasArsip.Masa_Retensi_Aktif_Tahun) || 0);
  if (!lama && !(d.berkas && d.berkas.b64)) return fail_('Unggah scan surat (PDF atau gambar).');
  if (d.berkas && d.berkas.b64) {
    var rahasia = klas.indexOf('Rahasia') >= 0, th = Number(p.Tanggal_Terima.slice(0, 4));
    var f = simpanUnggahan_(d.berkas, folderTahun_(rahasia ? 'FOLDER_RAHASIA' : 'FOLDER_SCAN_MASUK', th), 'SM ' + p.Tanggal_Terima + ' ' + p.Asal_Instansi.slice(0, 40));
    p.ID_Scan_Drive = f.getId();
  }
  if (lama) {
    ubah_('Surat_Masuk', id, p);
    audit_(ctx, 'SURAT_MASUK_DIUBAH', id, p.Perihal);
    return apiMasukGet_(ctx, { id: id });
  }
  p.ID_SuratMasuk = uuid_('sm'); p.Nomor_Agenda = ambilNomorAgenda_(keTanggal_(p.Tanggal_Terima)); p.Status = 'Baru';
  p.Diinput_Oleh = ctx.email; p.Dibuat_Pada = sekarang_(); p.Teks_OCR = '';
  tambah_('Surat_Masuk', p);
  audit_(ctx, 'SURAT_MASUK_DICATAT', p.ID_SuratMasuk, p.Nomor_Agenda + ' · ' + p.Asal_Instansi);
  objs_('Pengguna').forEach(function (u) {
    if (u.Status === 'Aktif' && normPeran_(u.Peran) === 'approver')
      antreNotif_(u.Email, '[SuratKilat] Surat masuk baru perlu disposisi: ' + p.Nomor_Agenda,
        emailHtml_('Surat masuk baru', [['No. Agenda', p.Nomor_Agenda], ['Dari', klas === 'Biasa' ? p.Asal_Instansi : '(' + klas + ')'], ['Perihal', perihalUmum_(p.Perihal, klas)]], tautanApp_('#/masuk/' + p.ID_SuratMasuk), 'Beri Disposisi'));
  });
  bump_('sys');
  var g = apiMasukGet_(ctx, { id: p.ID_SuratMasuk }); g.message = 'Surat masuk dicatat dengan No. Agenda ' + p.Nomor_Agenda + '.';
  return g;
}

function apiMasukScan_(ctx, d) {
  var m = cari_('Surat_Masuk', d.id); if (!m) return fail_('Surat masuk tidak ditemukan.');
  var a = aksesMasuk_(ctx, m);
  if (!a.isi) return fail_('Anda tidak memiliki akses ke scan surat ini.', { code: 'FORBIDDEN' });
  if (!m.ID_Scan_Drive) return fail_('Scan belum diunggah.');
  var f = DriveApp.getFileById(m.ID_Scan_Drive), blob = f.getBlob();
  audit_(ctx, str_(m.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0 ? 'LIHAT_SURAT_RAHASIA' : 'LIHAT_SCAN', m.ID_SuratMasuk, m.Nomor_Agenda);
  return ok_({ nama: f.getName(), b64: Utilities.base64Encode(blob.getBytes()), mime: blob.getContentType(), unduh: !!a.unduh,
    watermark: str_(m.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0 ? m.Klasifikasi_Keamanan.toUpperCase() + ' · ' + ctx.email : '' });
}

function apiMasukArsipkan_(ctx, d) {
  var peta = {}, n = 0;
  (d.ids || []).slice(0, 200).forEach(function (id) { var m = cari_('Surat_Masuk', id); if (m && m.Status !== 'Diarsipkan') { peta[id] = { Status: 'Diarsipkan' }; n++; } });
  ubahBanyak_('Surat_Masuk', peta);
  if (n) audit_(ctx, 'SURAT_MASUK_DIARSIPKAN', n + ' surat', Object.keys(peta).join(',').slice(0, 400));
  return ok_({ jumlah: n }, n + ' surat masuk diarsipkan.');
}

// ============================================================ Disposisi
function apiDispoBeri_(ctx, d) {
  var m = cari_('Surat_Masuk', d.idMasuk); if (!m) return fail_('Surat masuk tidak ditemukan.');
  var a = aksesMasuk_(ctx, m); if (!a.lihat) return fail_('Anda tidak memiliki akses ke surat ini.');
  var kepada = (d.kepada || []).map(emailNorm_).filter(function (e, i, arr) { return e && arr.indexOf(e) === i; });
  if (!kepada.length) return fail_('Pilih minimal satu penerima disposisi.');
  var instruksi = bersih_(d.instruksi, 1000); if (instruksi.length < 3) return fail_('Instruksi disposisi wajib diisi.');
  var batas = str_(d.batas).slice(0, 10); if (batas && !/^\d{4}-\d{2}-\d{2}$/.test(batas)) return fail_('Batas waktu tidak valid.');
  if (batas && batas < hariIni_()) return fail_('Batas waktu tidak boleh di masa lalu.');
  var baris = [];
  kepada.forEach(function (e) {
    var u = penggunaByEmail_(e); if (!u || u.Status !== 'Aktif') tolak_('Penerima ' + e + ' tidak terdaftar/aktif.');
    if (e === emailNorm_(ctx.email)) tolak_('Tidak bisa mendisposisikan kepada diri sendiri.');
    baris.push({ ID_Disposisi: uuid_('dp'), ID_SuratMasuk: m.ID_SuratMasuk, Dari: ctx.email, Kepada: e, Instruksi: instruksi, Batas_Waktu: batas,
      Status_Tindak_Lanjut: 'Belum', Catatan: '', Waktu_Selesai: '', Pengingat: '', Dibuat_Pada: sekarang_() });
  });
  tambahBanyak_('Disposisi', baris);
  if (m.Status === 'Baru' || m.Status === 'Selesai Tindak Lanjut') ubah_('Surat_Masuk', m.ID_SuratMasuk, { Status: 'Didisposisikan' });
  audit_(ctx, 'DISPOSISI_DIBERIKAN', m.ID_SuratMasuk, kepada.join(', ') + ' · ' + instruksi.slice(0, 120));
  baris.forEach(function (b) {
    antreNotif_(b.Kepada, '[SuratKilat] Disposisi baru: ' + m.Nomor_Agenda,
      emailHtml_('Anda menerima disposisi', [['Dari', ctx.nama], ['No. Agenda', m.Nomor_Agenda], ['Perihal', perihalUmum_(m.Perihal, m.Klasifikasi_Keamanan)], ['Instruksi', m.Klasifikasi_Keamanan === 'Biasa' ? instruksi : '(lihat di aplikasi)'], ['Batas waktu', batas ? deTanggalId(batas) : '-']],
        tautanApp_('#/disposisi'), 'Tindak Lanjuti'));
  });
  var g = apiMasukGet_(ctx, { id: m.ID_SuratMasuk }); g.message = 'Disposisi dikirim ke ' + kepada.length + ' penerima.';
  return g;
}

function apiDispoList_(ctx, d) {
  var lingkup = d.lingkup || 'saya', e = emailNorm_(ctx.email), masuk = {};
  objs_('Surat_Masuk').forEach(function (m) { masuk[m.ID_SuratMasuk] = m; });
  var out = [];
  objs_('Disposisi').forEach(function (x) {
    if (lingkup === 'saya' && emailNorm_(x.Kepada) !== e) return;
    if (lingkup === 'dari' && emailNorm_(x.Dari) !== e) return;
    if (lingkup === 'semua' && ctx.role === 'pemohon') return;
    var m = masuk[x.ID_SuratMasuk]; if (!m) return;
    var a = aksesMasuk_(ctx, m);
    if (!a.daftar) return;
    var r = ringkasDispo_(x, m);
    if (!a.lihat) { r.perihal = '••• Dokumen ' + m.Klasifikasi_Keamanan; r.asal = ''; r.instruksi = '•••'; }
    out.push(r);
  });
  out.sort(function (a, b) { return str_(b.dibuat) < str_(a.dibuat) ? -1 : 1; });
  return ok_(out);
}

function apiDispoUpdate_(ctx, d) {
  var x = cari_('Disposisi', d.id); if (!x) return fail_('Disposisi tidak ditemukan.');
  if (emailNorm_(x.Kepada) !== emailNorm_(ctx.email)) return fail_('Hanya penerima disposisi yang dapat memperbarui tindak lanjut.');
  var st = STATUS_TL.indexOf(d.status) >= 0 ? d.status : '';
  if (!st) return fail_('Status tindak lanjut tidak valid.');
  var catatan = bersih_(d.catatan, 1000);
  if (st !== 'Belum' && catatan.length < 3) return fail_('Tulis catatan tindak lanjut.');
  var patch = { Status_Tindak_Lanjut: st, Catatan: catatan, Waktu_Selesai: st === 'Selesai' ? sekarang_() : '' };
  ubah_('Disposisi', x.ID_Disposisi, patch);
  audit_(ctx, 'TINDAK_LANJUT', x.ID_Disposisi, st + ' · ' + catatan.slice(0, 120));
  var m = cari_('Surat_Masuk', x.ID_SuratMasuk);
  if (m) {
    var semua = disposisiSurat_(m.ID_SuratMasuk), selesai = semua.every(function (y) { return (y.ID_Disposisi === x.ID_Disposisi ? st : y.Status_Tindak_Lanjut) === 'Selesai'; });
    if (selesai && m.Status === 'Didisposisikan') ubah_('Surat_Masuk', m.ID_SuratMasuk, { Status: 'Selesai Tindak Lanjut' });
    if (st === 'Selesai') antreNotif_(x.Dari, '[SuratKilat] Disposisi selesai: ' + m.Nomor_Agenda,
      emailHtml_('Disposisi telah ditindaklanjuti', [['Oleh', ctx.nama], ['No. Agenda', m.Nomor_Agenda], ['Perihal', perihalUmum_(m.Perihal, m.Klasifikasi_Keamanan)]], tautanApp_('#/masuk/' + m.ID_SuratMasuk), 'Lihat'));
  }
  return ok_(ringkasDispo_(cari_('Disposisi', x.ID_Disposisi), m), 'Tindak lanjut diperbarui.');
}
