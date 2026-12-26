/**
 * Distribusi.gs — Buku ekspedisi (tanggal, cara kirim, penerima, bukti terima) dan pengiriman
 * surat lewat Gmail dengan lampiran PDF untuk klasifikasi yang mengizinkan (Biasa/Terbatas).
 */
function apiEkspList_(ctx, d) {
  var th = String(d.tahun || ''), sk = {};
  objs_('Surat_Keluar').forEach(function (s) { sk[s.ID_Surat] = s; });
  var out = objs_('Ekspedisi').filter(function (x) { return !th || str_(x.Tanggal_Kirim).slice(0, 4) === th; }).map(function (x) {
    var s = sk[x.ID_Surat] || {}, a = s.ID_Surat ? aksesKeluar_(ctx, s) : { lihat: false };
    return { id: x.ID, idSurat: x.ID_Surat, nomor: s.Nomor_Surat || '', perihal: a.lihat ? s.Perihal : '••• Dokumen ' + (s.Klasifikasi_Keamanan || ''), klas: s.Klasifikasi_Keamanan || '',
      tanggal: str_(x.Tanggal_Kirim).slice(0, 10), cara: x.Cara_Kirim, penerima: x.Penerima, adaBukti: !!x.Bukti_Terima, oleh: namaPengguna_(x.Dicatat_Oleh) };
  });
  out.sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; });
  // surat siap kirim (Ditandatangani) untuk dipilih di form
  var siap = objs_('Surat_Keluar').filter(function (s) { return s.Status === 'Ditandatangani' || s.Status === 'Dikirim'; }).map(function (s) {
    var a = aksesKeluar_(ctx, s); return { id: s.ID_Surat, nomor: s.Nomor_Surat, perihal: a.lihat ? s.Perihal : '•••', tujuan: a.lihat ? s.Tujuan : '', klas: s.Klasifikasi_Keamanan, status: s.Status };
  }).reverse().slice(0, 300);
  return ok_({ ekspedisi: out, siap: siap });
}

function tandaiDikirim_(s) { if (s.Status === 'Ditandatangani') ubah_('Surat_Keluar', s.ID_Surat, { Status: 'Dikirim', Diubah_Pada: sekarang_() }); }

function apiEkspSimpan_(ctx, d) {
  var s = cari_('Surat_Keluar', d.idSurat); if (!s) return fail_('Pilih surat yang akan dicatat pengirimannya.');
  if (['Ditandatangani', 'Dikirim', 'Diarsipkan'].indexOf(s.Status) < 0) return fail_('Hanya surat yang sudah ditandatangani yang dapat dikirim.');
  var cara = CARA_KIRIM.indexOf(d.cara) >= 0 ? d.cara : 'Lainnya', penerima = bersih_(d.penerima, 300);
  if (!penerima) return fail_('Isi nama penerima.');
  var tgl = str_(d.tanggal || hariIni_()).slice(0, 10);
  var bukti = '';
  if (d.berkas && d.berkas.b64) bukti = simpanUnggahan_(d.berkas, folderTahun_('FOLDER_BUKTI', Number(tgl.slice(0, 4))), 'Bukti ' + (s.Nomor_Surat || s.ID_Surat) + ' ' + tgl).getId();
  var id = str_(d.id);
  if (id) {
    var lama = cari_('Ekspedisi', id); if (!lama) return fail_('Data ekspedisi tidak ditemukan.');
    var patch = { Tanggal_Kirim: tgl, Cara_Kirim: cara, Penerima: penerima }; if (bukti) patch.Bukti_Terima = bukti;
    ubah_('Ekspedisi', id, patch);
  } else {
    id = uuid_('ek');
    tambah_('Ekspedisi', { ID: id, ID_Surat: s.ID_Surat, Tanggal_Kirim: tgl, Cara_Kirim: cara, Penerima: penerima, Bukti_Terima: bukti, Dicatat_Oleh: ctx.email });
  }
  tandaiDikirim_(s);
  audit_(ctx, 'EKSPEDISI_DICATAT', s.ID_Surat, cara + ' → ' + penerima);
  return ok_({ id: id }, 'Pengiriman dicatat' + (bukti ? ' beserta bukti terima.' : '.'));
}

function apiEkspEmail_(ctx, d) {
  var s = cari_('Surat_Keluar', d.idSurat); if (!s) return fail_('Surat tidak ditemukan.');
  if (['Ditandatangani', 'Dikirim'].indexOf(s.Status) < 0) return fail_('Surat belum ditandatangani.');
  var ke = daftarEmail_(Array.isArray(d.kepada) ? d.kepada.join(',') : d.kepada).filter(emailValid_);
  if (!ke.length) return fail_('Isi minimal satu alamat email penerima yang valid.');
  if (ke.length > 20) return fail_('Maksimal 20 alamat per pengiriman.');
  if (MailApp.getRemainingDailyQuota() < ke.length) return fail_('Kuota email harian Google habis. Coba lagi besok atau kirim manual.');
  var lampiran = s.Klasifikasi_Keamanan === 'Biasa' || s.Klasifikasi_Keamanan === 'Terbatas';
  var pesan = bersih_(d.pesan, 2000), inst = pengaturan_('INSTITUSI_NAMA');
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1F2937"><p>' + esc_(pesan || 'Dengan hormat, terlampir surat resmi dari ' + inst + '.').replace(/\n/g, '<br>') + '</p>' +
    '<p>Nomor: <b>' + esc_(s.Nomor_Surat) + '</b><br>Perihal: <b>' + esc_(lampiran ? s.Perihal : '(' + s.Klasifikasi_Keamanan + ')') + '</b></p>' +
    '<p>Keaslian surat dapat diverifikasi melalui QR Code pada dokumen atau tautan: <a href="' + esc_(urlVerifikasi_(s.Kode_Verifikasi)) + '">' + esc_(urlVerifikasi_(s.Kode_Verifikasi)) + '</a></p>' +
    (lampiran ? '' : '<p><i>Dokumen berklasifikasi ' + esc_(s.Klasifikasi_Keamanan) + ' tidak dilampirkan lewat email. Silakan hubungi pengirim.</i></p>') +
    '<p style="color:#6B7280;font-size:12px">' + esc_(inst) + ' · dikirim melalui SuratKilat</p></div>';
  var opsi = { to: ke.join(','), subject: (s.Nomor_Surat || 'Surat') + ' — ' + (lampiran ? s.Perihal : 'Surat ' + inst), htmlBody: html, name: inst };
  if (lampiran && s.ID_PDF_Drive) opsi.attachments = [DriveApp.getFileById(s.ID_PDF_Drive).getAs(MimeType.PDF)];
  MailApp.sendEmail(opsi);
  tambah_('Ekspedisi', { ID: uuid_('ek'), ID_Surat: s.ID_Surat, Tanggal_Kirim: hariIni_(), Cara_Kirim: 'Email', Penerima: ke.join(', '), Bukti_Terima: '', Dicatat_Oleh: ctx.email });
  tandaiDikirim_(s);
  audit_(ctx, 'SURAT_DIKIRIM_EMAIL', s.ID_Surat, ke.join(', ') + (lampiran ? ' (+PDF)' : ' (tanpa lampiran)'));
  return ok_({ terkirim: ke.length, lampiran: lampiran }, 'Email terkirim ke ' + ke.length + ' penerima' + (lampiran ? ' dengan lampiran PDF.' : ' tanpa lampiran (klasifikasi ' + s.Klasifikasi_Keamanan + ').'));
}

function apiEkspBukti_(ctx, d) {
  var x = cari_('Ekspedisi', d.id); if (!x || !x.Bukti_Terima) return fail_('Bukti terima tidak ada.');
  var blob = DriveApp.getFileById(x.Bukti_Terima).getBlob();
  return ok_({ nama: blob.getName(), b64: Utilities.base64Encode(blob.getBytes()), mime: blob.getContentType(), unduh: true });
}
