/**
 * SuratKeluar.gs — Generator & alur surat keluar:
 * Draf → Diajukan → (Revisi → Diajukan) → Disetujui → Ditandatangani (PDF + QR + hash) → Dikirim → Diarsipkan,
 * atau Dibatalkan sebelum Dikirim. Pemisahan tugas: pembuat tidak dapat menyetujui suratnya sendiri.
 */
var TAG_HTML_BOLEH = { p: 1, div: 1, br: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, ul: 1, ol: 1, li: 1 };
function sanitasiHtml_(html) {
  return String(html || '').slice(0, 30000)
    .replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?([a-z0-9]+)[^>]*>/gi, function (tag, nama) {
      nama = nama.toLowerCase();
      if (!TAG_HTML_BOLEH[nama]) return '';
      var tutup = tag.charAt(1) === '/';
      if (nama === 'b' && /font-weight\s*:\s*(normal|400)/i.test(tag)) return '';
      return tutup ? '</' + nama + '>' : '<' + nama + '>';
    });
}

// ============================================================ Hak akses per klasifikasi
function daftarEmail_(s) { return str_(s).toLowerCase().split(/[,;\s]+/).filter(String); }
function aksesKeluar_(ctx, s) {
  var kls = s.Klasifikasi_Keamanan || 'Biasa', r = ctx.role, e = emailNorm_(ctx.email);
  var pj = pejabatById_(s.ID_Pejabat);
  var ttd = !!(pj && emailNorm_(pj.Email) === e), pemilik = emailNorm_(s.Pemohon_Email) === e;
  var terkait = pemilik || ttd || daftarEmail_(s.Akses_Khusus).indexOf(e) >= 0;
  var semua = { daftar: true, lihat: true, isi: true, unduh: true, terkait: terkait, pemilik: pemilik, penandatangan: ttd };
  if ((s.Status === 'Draf' || s.Status === 'Revisi') && !pemilik && r !== 'superadmin') return { daftar: false, terkait: terkait };
  if (kls === 'Biasa') return semua;
  if (kls === 'Terbatas') return r !== 'pemohon' || terkait ? semua : { daftar: false };
  if (kls === 'Rahasia') {
    if (r !== 'pemohon') return semua;
    return terkait ? { daftar: true, lihat: true, isi: true, unduh: false, terkait: true, pemilik: pemilik } : { daftar: false };
  }
  // Sangat Rahasia: approver & penerima yang ditunjuk
  if (r === 'approver' || (terkait && r === 'superadmin')) return semua;
  if (terkait) return { daftar: true, lihat: true, isi: true, unduh: false, terkait: true, pemilik: pemilik };
  if (r === 'superadmin') return { daftar: true, lihat: false, isi: false, unduh: false, terkait: false };
  return { daftar: false };
}

function ringkasKeluar_(s, a) {
  var pj = jsonAman_(s.Pejabat_Penandatangan, null), pjNow = pj ? null : pejabatById_(s.ID_Pejabat);
  var tertutup = !a.lihat;
  return {
    t: 'K', id: s.ID_Surat, nomor: s.Nomor_Surat, tanggal: str_(s.Tanggal || s.Dibuat_Pada).slice(0, 10),
    perihal: tertutup ? '••• Dokumen ' + s.Klasifikasi_Keamanan : s.Perihal, tujuan: tertutup ? '' : s.Tujuan,
    jenis: s.ID_Jenis, unit: s.ID_Unit, kodeKlas: s.Kode_Klasifikasi, klas: s.Klasifikasi_Keamanan || 'Biasa', status: s.Status,
    pemohon: s.Pemohon_Email, pemohonNama: namaPengguna_(s.Pemohon_Email), idPejabat: s.ID_Pejabat,
    pejabat: pj ? pj.nama : (pjNow ? pjNow.Nama : ''), pejabatEmail: pjNow ? emailNorm_(pjNow.Email) : (pj ? pj.email : ''),
    diajukan: s.Diajukan_Pada, disetujui: s.Disetujui_Pada, dibuat: s.Dibuat_Pada, diubah: s.Diubah_Pada,
    retensi: str_(s.Tanggal_Jatuh_Retensi).slice(0, 10), adaPdf: !!s.ID_PDF_Drive, versi: Number(s.Versi) || 0, tte: s.Jenis_TTE || 'Internal',
    catatan: s.Status === 'Revisi' && !tertutup ? s.Catatan_Revisi : '', akses: { isi: !!a.isi, unduh: !!a.unduh, tertutup: tertutup }
  };
}

function apiSuratList_(ctx, d) {
  var lingkup = d.lingkup || 'semua', th = String(d.tahun || ''), e = emailNorm_(ctx.email), out = [];
  objs_('Surat_Keluar').forEach(function (s) {
    if (th && str_(s.Tanggal || s.Dibuat_Pada).slice(0, 4) !== th && lingkup === 'semua') return;
    if (lingkup === 'saya' && emailNorm_(s.Pemohon_Email) !== e) return;
    if (lingkup === 'persetujuan') { var pj = pejabatById_(s.ID_Pejabat); if (!pj || emailNorm_(pj.Email) !== e || s.Status === 'Draf') return; }
    var a = aksesKeluar_(ctx, s);
    if (!a.daftar) return;
    out.push(ringkasKeluar_(s, a));
  });
  out.sort(function (x, y) { return str_(y.diubah || y.dibuat) < str_(x.diubah || x.dibuat) ? -1 : 1; });
  return ok_(out);
}

function suratAtauTolak_(id) { var s = cari_('Surat_Keluar', id); if (!s) tolak_('Surat tidak ditemukan.'); return s; }

function apiSuratGet_(ctx, d) {
  var s = suratAtauTolak_(d.id), a = aksesKeluar_(ctx, s);
  if (!a.daftar) return fail_('Anda tidak memiliki akses ke surat ini.', { code: 'FORBIDDEN' });
  var r = ringkasKeluar_(s, a);
  if (a.lihat) {
    r.tembusan = jsonAman_(s.Tembusan, null) || daftarEmail_(s.Tembusan);
    r.aksesKhusus = s.Akses_Khusus; r.idTemplate = s.ID_Template; r.alasanBatal = s.Alasan_Batal;
    r.catatanRevisi = s.Catatan_Revisi; r.kodeVerifikasi = s.Kode_Verifikasi; r.hash = s.Hash_Dokumen;
    r.urlVerifikasi = s.Kode_Verifikasi ? urlVerifikasi_(s.Kode_Verifikasi) : '';
    r.ttd = jsonAman_(s.Pejabat_Penandatangan, null);
  }
  if (a.isi) {
    r.isian = jsonAman_(s.Data_Isian, {});
    if (str_(s.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0) audit_(ctx, 'LIHAT_SURAT_RAHASIA', s.ID_Surat, s.Nomor_Surat || s.Perihal);
  }
  r.riwayat = objs_('Versi_Surat').filter(function (v) { return v.ID_Surat === s.ID_Surat; }).map(function (v) {
    return { versi: v.Versi, oleh: namaPengguna_(v.Diubah_Oleh), waktu: v.Waktu, catatan: v.Catatan_Revisi, adaFile: !!v.ID_File };
  });
  r.ekspedisi = objs_('Ekspedisi').filter(function (x) { return x.ID_Surat === s.ID_Surat; }).map(function (x) {
    return { id: x.ID, tanggal: x.Tanggal_Kirim, cara: x.Cara_Kirim, penerima: x.Penerima, adaBukti: !!x.Bukti_Terima };
  });
  r.bolehSetujui = s.Status === 'Diajukan' && a.penandatangan && !a.pemilik && ctx.role === 'approver';
  r.bolehEdit = (s.Status === 'Draf' || s.Status === 'Revisi') && (a.pemilik || ctx.role === 'superadmin');
  r.bolehBatal = ['Dikirim', 'Diarsipkan', 'Dibatalkan'].indexOf(s.Status) < 0 && (a.pemilik || ctx.role === 'superadmin');
  return ok_(r);
}

/** Validasi & rapikan masukan form surat. */
function bacaFormSurat_(d) {
  var tpl = cari_('Master_Template', d.idTemplate);
  if (!tpl || tpl.Status_Aktif === 'Nonaktif') tolak_('Pilih template surat yang aktif.');
  var skema = jsonAman_(tpl.Daftar_Placeholder, { bidang: [] }), isianMasuk = d.isian || {}, isian = {};
  skema.bidang.forEach(function (b) {
    var v = isianMasuk[b.kunci];
    if (b.tipe === 'naskah') v = sanitasiHtml_(v);
    else if (b.tipe === 'daftar') v = (Array.isArray(v) ? v : []).slice(0, 100).map(function (it) { var o = {}; (b.kolom || []).forEach(function (k) { o[k.kunci] = bersih_(it && it[k.kunci], 500); }); return o; });
    else if (b.tipe === 'angka') v = v === '' || v === null || v === undefined ? '' : Number(v);
    else v = bersih_(v, b.tipe === 'area' ? 4000 : 1000);
    isian[b.kunci] = v;
  });
  var klas = KLASIFIKASI.indexOf(d.klasifikasi) >= 0 ? d.klasifikasi : 'Biasa';
  var jenis = jenisById_(d.idJenis || tpl.ID_Jenis); if (!jenis) tolak_('Jenis surat tidak valid.');
  var tembusan = (Array.isArray(d.tembusan) ? d.tembusan : str_(d.tembusan).split(/\n|;/)).map(function (x) { return bersih_(x, 200); }).filter(String).slice(0, 20);
  var akses = daftarEmail_(Array.isArray(d.aksesKhusus) ? d.aksesKhusus.join(',') : d.aksesKhusus).filter(emailValid_).slice(0, 30);
  var dataIsian = JSON.stringify(isian);
  if (dataIsian.length > 45000) tolak_('Isi surat terlalu panjang (maks ±45.000 karakter). Pindahkan sebagian ke lampiran.');
  return {
    tpl: tpl, skema: skema, isian: isian,
    patch: {
      ID_Template: tpl.ID_Template, ID_Jenis: jenis.ID_Jenis, ID_Unit: str_(d.idUnit), Kode_Klasifikasi: str_(d.kodeKlasifikasi || jenis.Kode_Klasifikasi_Default),
      Klasifikasi_Keamanan: klas, Perihal: bersih_(d.perihal, 300), Tujuan: bersih_(d.tujuan, 500), Tembusan: JSON.stringify(tembusan),
      ID_Pejabat: str_(d.idPejabat), Akses_Khusus: akses.join(', '), Data_Isian: dataIsian,
      Jenis_TTE: String(jenis.Perlu_TTE_Tersertifikasi).toLowerCase() === 'ya' ? 'Tersertifikasi (Fase 2)' : 'Internal'
    }
  };
}

/** Periksa kelengkapan sebelum diajukan. */
function cekLengkap_(s, skema) {
  var salah = [];
  if (!s.Perihal) salah.push('Perihal');
  if (!s.Tujuan) salah.push('Tujuan / Penerima');
  if (!unitById_(s.ID_Unit)) salah.push('Unit kerja');
  if (!klasById_(s.Kode_Klasifikasi)) salah.push('Kode klasifikasi arsip');
  var isian = jsonAman_(s.Data_Isian, {});
  (skema.bidang || []).forEach(function (b) {
    if (!b.wajib) return;
    var v = isian[b.kunci];
    var kosong = b.tipe === 'daftar' ? !(v && v.length) : b.tipe === 'naskah' ? !deTeksPolos_(v).trim() : str_(v).trim() === '';
    if (kosong) salah.push(b.label);
    if (b.tipe === 'tanggal' && v && !/^\d{4}-\d{2}-\d{2}$/.test(str_(v))) salah.push(b.label + ' (format tanggal)');
  });
  var pj = pejabatById_(s.ID_Pejabat);
  if (!pj || pj.Status === 'Nonaktif' || !pejabatBerlaku_(pj)) salah.push('Pejabat penanda tangan (aktif)');
  else {
    var u = penggunaByEmail_(pj.Email);
    if (!u || u.Status !== 'Aktif' || normPeran_(u.Peran) !== 'approver') tolak_('Pejabat ' + pj.Nama + ' belum punya akun Approver aktif (email ' + (pj.Email || '-') + '). Hubungi Admin.');
  }
  if (salah.length) tolak_('Lengkapi dulu: ' + salah.join(', ') + '.');
  return pj;
}

function apiSuratSimpan_(ctx, d) {
  var f = bacaFormSurat_(d), id = str_(d.id), s;
  if (id) {
    s = suratAtauTolak_(id);
    var a = aksesKeluar_(ctx, s);
    if (!(a.pemilik || ctx.role === 'superadmin')) return fail_('Hanya pembuat surat yang dapat mengubahnya.');
    if (s.Status !== 'Draf' && s.Status !== 'Revisi') return fail_('Surat berstatus ' + s.Status + ' tidak bisa diubah.');
    f.patch.Diubah_Pada = sekarang_();
    s = ubah_('Surat_Keluar', id, f.patch);
    audit_(ctx, 'SURAT_DIUBAH', id, f.patch.Perihal);
  } else {
    f.patch.ID_Surat = uuid_('sk'); f.patch.Status = 'Draf'; f.patch.Pemohon_Email = ctx.email; f.patch.Versi = 1;
    f.patch.Dibuat_Pada = f.patch.Diubah_Pada = sekarang_(); f.patch.Tanggal = '';
    s = tambah_('Surat_Keluar', f.patch); id = f.patch.ID_Surat;
    audit_(ctx, 'SURAT_DIBUAT', id, f.patch.Perihal);
  }
  if (d.ajukan) return apiSuratAjukan_(ctx, { id: id });
  return ok_(ringkasKeluar_(cari_('Surat_Keluar', id), aksesKeluar_(ctx, cari_('Surat_Keluar', id))), 'Draf tersimpan.');
}

function apiSuratAjukan_(ctx, d) {
  var hasil = dalamKunci_(function () {
    var s = suratAtauTolak_(d.id), a = aksesKeluar_(ctx, s);
    if (!(a.pemilik || ctx.role === 'superadmin')) tolak_('Hanya pembuat surat yang dapat mengajukannya.');
    if (s.Status !== 'Draf' && s.Status !== 'Revisi') tolak_('Surat berstatus ' + s.Status + ' tidak bisa diajukan.');
    var tpl = cari_('Master_Template', s.ID_Template);
    var pj = cekLengkap_(s, jsonAman_(tpl && tpl.Daftar_Placeholder, { bidang: [] }));
    if (emailNorm_(pj.Email) === emailNorm_(s.Pemohon_Email)) tolak_('Pemisahan tugas: pejabat penanda tangan tidak boleh sama dengan pembuat surat. Pilih pejabat lain.');
    var patch = { Status: 'Diajukan', Diajukan_Pada: sekarang_(), Diubah_Pada: sekarang_(), Catatan_Revisi: s.Status === 'Revisi' ? s.Catatan_Revisi : '' };
    var versi = Number(s.Versi || 1) + (s.Status === 'Revisi' ? 1 : 0); patch.Versi = versi;
    if (pengaturan_('NOMOR_SAAT') === 'ajukan' && !s.Nomor_Surat) patch.Nomor_Surat = ambilNomor_(s.ID_Jenis, s.ID_Unit, s.ID_Surat, new Date()).nomor;
    ubah_('Surat_Keluar', s.ID_Surat, patch);
    tambah_('Versi_Surat', { ID_Surat: s.ID_Surat, Versi: versi, ID_File: '', Diubah_Oleh: ctx.email, Waktu: sekarang_(), Catatan_Revisi: s.Status === 'Revisi' ? 'Diajukan ulang setelah revisi' : 'Diajukan' });
    return { s: s, pj: pj, nomor: patch.Nomor_Surat || s.Nomor_Surat };
  });
  audit_(ctx, 'SURAT_DIAJUKAN', d.id, hasil.nomor || hasil.s.Perihal);
  var kls = hasil.s.Klasifikasi_Keamanan;
  antreNotif_(hasil.pj.Email, '[SuratKilat] Menunggu persetujuan: ' + (hasil.nomor || 'surat baru'),
    emailHtml_('Surat menunggu persetujuan Anda', [
      ['Pemohon', namaPengguna_(hasil.s.Pemohon_Email)], ['Nomor', hasil.nomor || '(dibuat saat disetujui)'],
      ['Perihal', perihalUmum_(hasil.s.Perihal, kls)], ['Klasifikasi', kls]
    ], tautanApp_('#/persetujuan/' + d.id), 'Buka & Setujui'));
  return ok_(ringkasKeluar_(cari_('Surat_Keluar', d.id), aksesKeluar_(ctx, cari_('Surat_Keluar', d.id))), 'Surat diajukan ke ' + hasil.pj.Nama + '.');
}

function apiSuratSetujui_(ctx, d) {
  var s = suratAtauTolak_(d.id), pj = pejabatById_(s.ID_Pejabat);
  if (s.Status !== 'Diajukan') return fail_('Surat berstatus ' + s.Status + ', tidak menunggu persetujuan.');
  if (!pj || emailNorm_(pj.Email) !== emailNorm_(ctx.email)) return fail_('Hanya pejabat penanda tangan surat ini yang dapat menyetujui.');
  if (emailNorm_(s.Pemohon_Email) === emailNorm_(ctx.email)) return fail_('Pemisahan tugas: Anda tidak dapat menyetujui surat yang Anda buat sendiri.');
  var cek = cekPin_(pj, String(d.pin || ''));
  if (!cek.ok) { audit_(ctx, 'PIN_GAGAL', s.ID_Surat, cek.pesan); return fail_(cek.pesan, { code: cek.kunci ? 'PIN_LOCKED' : cek.belumAda ? 'PIN_BELUM' : 'PIN_SALAH', sisa: cek.sisa }); }
  dalamKunci_(function () {
    tbl_('Surat_Keluar', true); var segar = cari_('Surat_Keluar', s.ID_Surat);
    if (segar.Status !== 'Diajukan') tolak_('Surat sudah diproses oleh sesi lain (status ' + segar.Status + ').');
    var patch = { Status: 'Disetujui', Disetujui_Pada: sekarang_(), Diubah_Pada: sekarang_() };
    if (!segar.Nomor_Surat) patch.Nomor_Surat = ambilNomor_(segar.ID_Jenis, segar.ID_Unit, segar.ID_Surat, new Date()).nomor;
    ubah_('Surat_Keluar', s.ID_Surat, patch);
  });
  audit_(ctx, 'SURAT_DISETUJUI', s.ID_Surat, 'Google+PIN');
  var t = terbitkan_(s.ID_Surat, ctx);
  if (!t.success) return ok_(ringkasKeluar_(cari_('Surat_Keluar', s.ID_Surat), aksesKeluar_(ctx, cari_('Surat_Keluar', s.ID_Surat))), 'Disetujui, tetapi PDF belum terbit: ' + t.message + ' Tekan "Terbitkan ulang PDF".');
  return t;
}

/** Render final + QR + hash + arsip PDF. Status → Ditandatangani. */
function terbitkan_(id, ctx) {
  var s = suratAtauTolak_(id);
  if (s.Status !== 'Disetujui') return fail_('Surat belum disetujui.');
  try {
    var pj = pejabatById_(s.ID_Pejabat) || {}, kode = s.Kode_Verifikasi || acak_(20), tgl = new Date();
    var rahasia = str_(s.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0;
    var folder = folderTahun_(rahasia ? 'FOLDER_RAHASIA' : 'FOLDER_ARSIP_KELUAR', tgl.getFullYear());
    var hasil = renderSurat_(s, { final: true, nomor: s.Nomor_Surat, tanggal: tgl, kode: kode, pejabat: pj, folder: folder });
    var pdfFile = folder.createFile(hasil.pdf);
    hasil.file.setTrashed(true);
    var hash = sha256Hex_(hasil.pdf.getBytes());
    var klas = klasById_(s.Kode_Klasifikasi), th = klas ? Number(klas.Masa_Retensi_Aktif_Tahun) || 0 : 0;
    var snap = { id: pj.ID_Pejabat, nama: pj.Nama, jabatan: pj.Jabatan, nip: pj.NIP, email: emailNorm_(pj.Email), waktu: sekarang_(), metode: 'Google+PIN' };
    var versi = Number(s.Versi || 1);
    ubah_('Surat_Keluar', id, { Status: 'Ditandatangani', Tanggal: fmt_(tgl, 'yyyy-MM-dd'), Kode_Verifikasi: kode, Hash_Dokumen: hash, ID_PDF_Drive: pdfFile.getId(),
      Pejabat_Penandatangan: JSON.stringify(snap), Tanggal_Jatuh_Retensi: tambahTahun_(tgl, th), Diubah_Pada: sekarang_() });
    tambah_('Versi_Surat', { ID_Surat: id, Versi: versi, ID_File: pdfFile.getId(), Diubah_Oleh: ctx.email, Waktu: sekarang_(), Catatan_Revisi: 'PDF final ditandatangani (SHA-256 ' + hash.slice(0, 12) + '…)' });
    audit_(ctx, 'SURAT_DITANDATANGANI', id, s.Nomor_Surat + ' · ' + hash.slice(0, 16));
    antreNotif_(s.Pemohon_Email, '[SuratKilat] Surat disetujui: ' + s.Nomor_Surat,
      emailHtml_('Surat Anda telah disetujui dan ditandatangani', [['Nomor', s.Nomor_Surat], ['Perihal', perihalUmum_(s.Perihal, s.Klasifikasi_Keamanan)], ['Penanda tangan', pj.Nama + ' — ' + pj.Jabatan]],
        tautanApp_('#/surat/' + id), 'Lihat Surat'));
    bump_('sys');
    var segar = cari_('Surat_Keluar', id);
    return ok_(ringkasKeluar_(segar, aksesKeluar_(ctx, segar)), 'Surat ' + s.Nomor_Surat + ' disetujui & PDF ber-QR telah terbit.');
  } catch (e) {
    console.error('terbitkan_: ' + (e && e.message));
    return fail_(pesanError_(e));
  }
}

function apiSuratTerbitUlang_(ctx, d) {
  var s = suratAtauTolak_(d.id), pj = pejabatById_(s.ID_Pejabat);
  if (ctx.role !== 'superadmin' && !(pj && emailNorm_(pj.Email) === emailNorm_(ctx.email))) return fail_('Tidak berwenang.');
  return terbitkan_(d.id, ctx);
}

function apiSuratRevisi_(ctx, d) {
  var catatan = bersih_(d.catatan, 1000);
  if (catatan.length < 5) return fail_('Catatan revisi wajib diisi (minimal 5 karakter).');
  var s = suratAtauTolak_(d.id), pj = pejabatById_(s.ID_Pejabat);
  if (s.Status !== 'Diajukan') return fail_('Surat tidak dalam status Diajukan.');
  if (!pj || emailNorm_(pj.Email) !== emailNorm_(ctx.email)) return fail_('Hanya pejabat penanda tangan yang dapat meminta revisi.');
  ubah_('Surat_Keluar', s.ID_Surat, { Status: 'Revisi', Catatan_Revisi: catatan, Diubah_Pada: sekarang_() });
  tambah_('Versi_Surat', { ID_Surat: s.ID_Surat, Versi: Number(s.Versi || 1), ID_File: '', Diubah_Oleh: ctx.email, Waktu: sekarang_(), Catatan_Revisi: 'Minta revisi: ' + catatan });
  audit_(ctx, 'SURAT_REVISI', s.ID_Surat, catatan.slice(0, 200));
  antreNotif_(s.Pemohon_Email, '[SuratKilat] Perlu revisi: ' + (s.Nomor_Surat || 'surat Anda'),
    emailHtml_('Surat Anda dikembalikan untuk revisi', [['Perihal', perihalUmum_(s.Perihal, s.Klasifikasi_Keamanan)], ['Dari', pj.Nama], ['Catatan', s.Klasifikasi_Keamanan === 'Biasa' ? catatan : '(lihat di aplikasi)']],
      tautanApp_('#/buat/' + s.ID_Surat), 'Perbaiki Surat'));
  var segar = cari_('Surat_Keluar', s.ID_Surat);
  return ok_(ringkasKeluar_(segar, aksesKeluar_(ctx, segar)), 'Surat dikembalikan ke pemohon untuk revisi.');
}

function apiSuratBatal_(ctx, d) {
  var alasan = bersih_(d.alasan, 500);
  if (alasan.length < 5) return fail_('Alasan pembatalan wajib diisi.');
  var s = suratAtauTolak_(d.id), a = aksesKeluar_(ctx, s);
  if (!(a.pemilik || ctx.role === 'superadmin')) return fail_('Hanya pembuat surat atau Superadmin yang dapat membatalkan.');
  if (['Dikirim', 'Diarsipkan', 'Dibatalkan'].indexOf(s.Status) >= 0) return fail_('Surat berstatus ' + s.Status + ' tidak dapat dibatalkan.');
  ubah_('Surat_Keluar', s.ID_Surat, { Status: 'Dibatalkan', Alasan_Batal: alasan, Diubah_Pada: sekarang_() });
  batalkanNomor_(s.Nomor_Surat, alasan);
  audit_(ctx, 'SURAT_DIBATALKAN', s.ID_Surat, (s.Nomor_Surat || '-') + ' · ' + alasan);
  if (emailNorm_(s.Pemohon_Email) !== emailNorm_(ctx.email)) antreNotif_(s.Pemohon_Email, '[SuratKilat] Surat dibatalkan: ' + (s.Nomor_Surat || ''), emailHtml_('Surat dibatalkan', [['Perihal', perihalUmum_(s.Perihal, s.Klasifikasi_Keamanan)], ['Alasan', alasan]], tautanApp_('#/surat/' + s.ID_Surat), 'Lihat'));
  bump_('sys');
  var segar = cari_('Surat_Keluar', s.ID_Surat);
  return ok_(ringkasKeluar_(segar, aksesKeluar_(ctx, segar)), 'Surat dibatalkan' + (s.Nomor_Surat ? '; nomor ' + s.Nomor_Surat + ' ditandai batal dan tidak dipakai ulang.' : '.'));
}

/** Pratinjau PDF draf (tanpa nomor & tanpa QR). Untuk surat yang sudah terbit, mengembalikan PDF final. */
function apiSuratPratinjau_(ctx, d) {
  var s;
  if (d.id && !d.form) {
    s = suratAtauTolak_(d.id);
    var a = aksesKeluar_(ctx, s);
    if (!a.isi) return fail_('Anda tidak memiliki akses ke isi surat ini.', { code: 'FORBIDDEN' });
    if (s.ID_PDF_Drive) return apiSuratPdf_(ctx, { id: s.ID_Surat, lihat: true });
  } else {
    var f = bacaFormSurat_(d.form || {});
    s = f.patch; s.ID_Surat = 'pratinjau'; s.Pemohon_Email = ctx.email; s.Status = 'Draf';
  }
  var hasil = renderSurat_(s, { final: false });
  var b64 = Utilities.base64Encode(hasil.pdf.getBytes());
  try { hasil.file.setTrashed(true); } catch (e) { }
  return ok_({ nama: hasil.pdf.getName(), b64: b64, mime: 'application/pdf', draf: true });
}

function apiSuratPdf_(ctx, d) {
  var s = suratAtauTolak_(d.id), a = aksesKeluar_(ctx, s);
  if (!a.isi) return fail_('Anda tidak memiliki akses ke dokumen ini.', { code: 'FORBIDDEN' });
  if (!d.lihat && !a.unduh) return fail_('Klasifikasi ' + s.Klasifikasi_Keamanan + ': dokumen hanya bisa dilihat, tidak boleh diunduh oleh peran Anda.');
  if (!s.ID_PDF_Drive) return fail_('PDF final belum tersedia.');
  var blob = DriveApp.getFileById(s.ID_PDF_Drive).getBlob();
  audit_(ctx, str_(s.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0 ? 'LIHAT_SURAT_RAHASIA' : (d.lihat ? 'LIHAT_PDF' : 'UNDUH_PDF'), s.ID_Surat, s.Nomor_Surat);
  return ok_({ nama: (s.Nomor_Surat || 'surat').replace(/[\/\\]/g, '-') + '.pdf', b64: Utilities.base64Encode(blob.getBytes()), mime: 'application/pdf',
    unduh: !!a.unduh, watermark: str_(s.Klasifikasi_Keamanan).indexOf('Rahasia') >= 0 ? s.Klasifikasi_Keamanan.toUpperCase() + ' · ' + ctx.email : '' });
}

function apiSuratArsipkan_(ctx, d) {
  var ids = (d.ids || []).slice(0, 200), peta = {}, n = 0;
  ids.forEach(function (id) { var s = cari_('Surat_Keluar', id); if (s && (s.Status === 'Dikirim' || s.Status === 'Ditandatangani')) { peta[id] = { Status: 'Diarsipkan', Diubah_Pada: sekarang_() }; n++; } });
  ubahBanyak_('Surat_Keluar', peta);
  if (n) audit_(ctx, 'SURAT_DIARSIPKAN', n + ' surat', Object.keys(peta).join(',').slice(0, 400));
  return ok_({ jumlah: n }, n ? n + ' surat dipindahkan ke arsip.' : 'Tidak ada surat yang bisa diarsipkan (hanya status Ditandatangani/Dikirim).');
}

function apiSuratVersi_(ctx, d) { var g = apiSuratGet_(ctx, d); return g.success ? ok_(g.data.riwayat) : g; }

// ============================================================ Bantuan notifikasi
function perihalUmum_(perihal, klas) { return klas === 'Biasa' || !klas ? str_(perihal).slice(0, 120) : '(' + klas + ' — lihat di aplikasi)'; }
function tautanApp_(hash) { var fe = str_(pengaturan_('URL_FRONTEND')).replace(/\/+$/, ''); return fe ? fe + '/' + hash : ''; }
function emailHtml_(judul, baris, tautan, labelTombol) {
  var inst = esc_(pengaturan_('INSTITUSI_NAMA'));
  return '<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden">' +
    '<div style="background:#1D5BBF;color:#fff;padding:16px 20px;font-weight:700">SuratKilat · ' + inst + '</div>' +
    '<div style="padding:20px;color:#1F2937"><h2 style="margin:0 0 12px;font-size:18px">' + esc_(judul) + '</h2>' +
    '<table style="font-size:14px;border-collapse:collapse">' + (baris || []).map(function (b) { return '<tr><td style="padding:4px 12px 4px 0;color:#6B7280">' + esc_(b[0]) + '</td><td style="padding:4px 0"><b>' + esc_(b[1]) + '</b></td></tr>'; }).join('') + '</table>' +
    (tautan ? '<p style="margin:20px 0 4px"><a href="' + esc_(tautan) + '" style="background:#2563C9;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">' + esc_(labelTombol || 'Buka Aplikasi') + '</a></p>' : '') +
    '<p style="font-size:12px;color:#6B7280;margin-top:18px">Email otomatis. Isi surat tidak dicantumkan demi kerahasiaan — buka di aplikasi.</p></div></div>';
}
function folderTahun_(kunciProp, th) {
  var k = kunciProp + '_' + th, id = prop_(k);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  var induk = DriveApp.getFolderById(prop_(kunciProp)), it = induk.getFoldersByName(String(th));
  var f = it.hasNext() ? it.next() : induk.createFolder(String(th));
  setProp_(k, f.getId());
  return f;
}
