/**
 * Verifikasi.gs — Verifikasi keaslian surat lewat QR (publik, tanpa login).
 * Hanya menampilkan: nomor surat, tanggal, instansi penerbit, status keaslian, jenis pengesahan, dan hash
 * (untuk mencocokkan PDF yang diunggah pengunjung di peramban). Isi, perihal, dan tujuan TIDAK ditampilkan.
 */
function apiVerifCek_(ctx, d) {
  var kode = String(d.kode || '').trim();
  var c = CacheService.getScriptCache(), menit = 'vgagal_' + Math.floor(Date.now() / 60000);
  if (Number(c.get(menit) || 0) > 120) return fail_('Terlalu banyak percobaan. Coba lagi 1 menit lagi.', { code: 'RATE' });
  var hasil = { status: 'Tidak ditemukan', instansi: pengaturan_('INSTITUSI_NAMA') };
  if (/^[A-Za-z0-9]{12,40}$/.test(kode)) {
    var cacheKey = 'vf_' + kode + '_' + ver_('Surat_Keluar'), simpan = CacheX.get(cacheKey);
    if (simpan) return ok_(simpan);
    var s = cari_('Surat_Keluar', kode, 'Kode_Verifikasi');
    if (s) {
      var ttdTerbit = ['Ditandatangani', 'Dikirim', 'Diarsipkan'].indexOf(s.Status) >= 0;
      hasil = {
        status: s.Status === 'Dibatalkan' ? 'Dibatalkan' : ttdTerbit ? 'Sah' : 'Tidak ditemukan',
        nomor: s.Nomor_Surat, tanggal: deTanggalId(s.Tanggal), tanggalIso: str_(s.Tanggal).slice(0, 10), instansi: pengaturan_('INSTITUSI_NAMA'),
        pengesahan: s.Jenis_TTE && s.Jenis_TTE.indexOf('Tersertifikasi') === 0 ? 'TTE Tersertifikasi' : 'Persetujuan Internal (bukan TTE tersertifikasi)',
        hash: s.Hash_Dokumen, dibatalkanPada: s.Status === 'Dibatalkan' ? str_(s.Diubah_Pada).slice(0, 10) : ''
      };
      CacheX.put(cacheKey, hasil, 3600);
      return ok_(hasil);
    }
  }
  c.put(menit, String(Number(c.get(menit) || 0) + 1), 120);
  return ok_(hasil);
}

/** Cadangan bila QR menunjuk langsung ke URL /exec?v=… (frontend belum diatur). */
function halamanVerifikasi_(kode) {
  var r = apiVerifCek_(null, { kode: kode }).data || { status: 'Tidak ditemukan' };
  var sah = r.status === 'Sah', batal = r.status === 'Dibatalkan';
  var warna = sah ? '#166534' : '#991B1B', latar = sah ? '#DCFCE7' : '#FEE2E2', ikon = sah ? '✓' : '✕';
  var html = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verifikasi Surat</title></head>' +
    '<body style="margin:0;background:#2563C9;font-family:Inter,Arial,sans-serif;color:#1F2937">' +
    '<div style="max-width:440px;margin:32px auto;background:#fff;border-radius:28px;padding:28px;text-align:center">' +
    '<div style="font-size:12px;letter-spacing:.08em;font-weight:700;color:#6B7280">VERIFIKASI KEASLIAN SURAT</div>' +
    '<div style="margin:6px 0 18px;font-weight:700">' + esc_(r.instansi || pengaturan_('INSTITUSI_NAMA')) + '</div>' +
    '<div style="width:84px;height:84px;border-radius:50%;margin:0 auto;background:' + latar + ';color:' + warna + ';font-size:44px;line-height:84px;font-weight:700">' + ikon + '</div>' +
    '<h1 style="font-size:24px;color:' + warna + '">' + (sah ? 'Surat Sah' : batal ? 'Surat Dibatalkan' : 'Tidak Ditemukan') + '</h1>' +
    (r.nomor ? '<table style="margin:auto;text-align:left;font-size:14px"><tr><td style="color:#6B7280;padding:4px 12px 4px 0">Nomor</td><td><b>' + esc_(r.nomor) + '</b></td></tr>' +
      '<tr><td style="color:#6B7280;padding:4px 12px 4px 0">Tanggal</td><td><b>' + esc_(r.tanggal) + '</b></td></tr>' +
      '<tr><td style="color:#6B7280;padding:4px 12px 4px 0">Pengesahan</td><td>' + esc_(r.pengesahan) + '</td></tr></table>' : '<p>Kode verifikasi tidak dikenal. Dokumen mungkin palsu atau kode salah ketik.</p>') +
    '<p style="font-size:12px;color:#6B7280;margin-top:22px">Halaman ini tidak menampilkan isi surat.</p></div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('Verifikasi Surat').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
