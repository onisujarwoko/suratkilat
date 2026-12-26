/**
 * Nomor.gs — Penomoran otomatis anti-bentrok (LockService), format terkonfigurasi per jenis & unit,
 * reset per tahun, Registri_Nomor (nomor batal tidak pernah dipakai ulang), nomor agenda surat masuk.
 */

/** Ganti token format: {no} {kode_jenis} {kode_unit} {bulan_romawi} {bulan} {tahun} {singkat}. */
function formatNomor_(format, urut, ctx) {
  var pad = Math.max(1, Math.min(6, Number(pengaturan_('NOMOR_PAD')) || 3));
  var d = ctx.tanggal || new Date();
  return String(format || pengaturan_('FORMAT_NOMOR_BAWAAN'))
    .replace(/\{no\}/gi, ('000000' + urut).slice(-pad))
    .replace(/\{kode_jenis\}/gi, ctx.kodeJenis || '')
    .replace(/\{kode_unit\}/gi, ctx.kodeUnit || '')
    .replace(/\{bulan_romawi\}/gi, ROMAWI[d.getMonth()])
    .replace(/\{bulan\}/gi, ('0' + (d.getMonth() + 1)).slice(-2))
    .replace(/\{tahun\}/gi, String(d.getFullYear()))
    .replace(/\{singkat\}/gi, pengaturan_('INSTITUSI_SINGKAT'));
}

/**
 * Ambil nomor berikutnya untuk (jenis, unit) di dalam kunci.
 * Membaca baris konfigurasi LANGSUNG dari sheet (bukan cache) agar dua pengguna bersamaan tidak mendapat nomor sama.
 */
function ambilNomor_(idJenis, idUnit, idSurat, tanggal) {
  var jenis = jenisById_(idJenis), unit = unitById_(idUnit);
  if (!jenis) tolak_('Jenis surat tidak valid.');
  if (!unit) tolak_('Unit kerja tidak valid.');
  var tgl = tanggal || new Date(), th = tgl.getFullYear();
  return dalamKunci_(function () {
    var t = tbl_('Konfigurasi_Penomoran', true), ix = t.ix, sh = sh_('Konfigurasi_Penomoran'), r = -1, baris;
    for (var i = 0; i < t.rows.length; i++) if (str_(t.rows[i][ix.ID_Jenis]) === idJenis && str_(t.rows[i][ix.Kode_Unit]) === str_(unit.Kode_Unit)) { r = i; break; }
    if (r < 0) {
      baris = { ID: uuid_('nom'), ID_Jenis: idJenis, Kode_Unit: unit.Kode_Unit, Nomor_Terakhir: 0, Tahun: th, Format: pengaturan_('FORMAT_NOMOR_BAWAAN') };
      tambah_('Konfigurasi_Penomoran', baris);
      t = tbl_('Konfigurasi_Penomoran', true); r = t.rows.length - 1;
    } else baris = barisKeObj_(t, t.rows[r], r);
    var urut = (Number(baris.Tahun) === th ? Number(baris.Nomor_Terakhir) || 0 : 0);
    var reg = {}; objs_('Registri_Nomor').forEach(function (x) { reg[str_(x.Nomor_Surat)] = 1; });
    var nomor, aman = 0;
    do { urut++; nomor = formatNomor_(baris.Format, urut, { tanggal: tgl, kodeJenis: jenis.Kode_Jenis, kodeUnit: unit.Kode_Unit }); } while (reg[nomor] && aman++ < 500);
    tulisUrut_(sh, r + 2, ix, urut, th);
    lupakan_('Konfigurasi_Penomoran');
    tambah_('Registri_Nomor', { Nomor_Surat: nomor, ID_Surat: idSurat, Status: 'Terpakai', Waktu: sekarang_(), Alasan_Batal: '' });
    return { nomor: nomor, urut: urut };
  });
}

function tulisUrut_(sh, baris, ix, urut, th) {
  if (ix.Tahun === ix.Nomor_Terakhir + 1) sh.getRange(baris, ix.Nomor_Terakhir + 1, 1, 2).setValues([[urut, th]]);
  else { sh.getRange(baris, ix.Nomor_Terakhir + 1).setValue(urut); sh.getRange(baris, ix.Tahun + 1).setValue(th); }
}

/** Tandai nomor batal di registri (tidak pernah dipakai ulang). */
function batalkanNomor_(nomor, alasan) {
  if (!nomor) return;
  if (cari_('Registri_Nomor', nomor)) ubah_('Registri_Nomor', nomor, { Status: 'Dibatalkan', Alasan_Batal: str_(alasan).slice(0, 300), Waktu: sekarang_() });
}

/** Nomor agenda surat masuk — memakai baris khusus di Konfigurasi_Penomoran (ID_Jenis = SURAT_MASUK). */
function ambilNomorAgenda_(tanggal) {
  var tgl = tanggal || new Date(), th = tgl.getFullYear();
  return dalamKunci_(function () {
    var t = tbl_('Konfigurasi_Penomoran', true), ix = t.ix, r = -1, baris;
    for (var i = 0; i < t.rows.length; i++) if (str_(t.rows[i][ix.ID_Jenis]) === 'SURAT_MASUK') { r = i; break; }
    if (r < 0) {
      tambah_('Konfigurasi_Penomoran', { ID: 'nom-agenda', ID_Jenis: 'SURAT_MASUK', Kode_Unit: 'AGENDA', Nomor_Terakhir: 0, Tahun: th, Format: pengaturan_('FORMAT_AGENDA_MASUK') });
      t = tbl_('Konfigurasi_Penomoran', true); r = t.rows.length - 1;
    }
    baris = barisKeObj_(t, t.rows[r], r);
    var urut = (Number(baris.Tahun) === th ? Number(baris.Nomor_Terakhir) || 0 : 0) + 1;
    tulisUrut_(sh_('Konfigurasi_Penomoran'), r + 2, ix, urut, th);
    lupakan_('Konfigurasi_Penomoran');
    return formatNomor_(baris.Format || pengaturan_('FORMAT_AGENDA_MASUK'), urut, { tanggal: tgl, kodeJenis: 'SM', kodeUnit: 'AGENDA' });
  });
}

function apiPenomoranList_() {
  var jenis = {}; objs_('Jenis_Surat').forEach(function (j) { jenis[j.ID_Jenis] = j; });
  return ok_(objs_('Konfigurasi_Penomoran').map(function (r) {
    var j = jenis[r.ID_Jenis];
    return { id: r.ID, idJenis: r.ID_Jenis, namaJenis: r.ID_Jenis === 'SURAT_MASUK' ? 'Agenda Surat Masuk' : (j ? j.Nama_Jenis : r.ID_Jenis), kodeUnit: r.Kode_Unit,
      terakhir: Number(r.Nomor_Terakhir) || 0, tahun: r.Tahun, format: r.Format,
      contoh: formatNomor_(r.Format, (Number(r.Nomor_Terakhir) || 0) + 1, { tanggal: new Date(), kodeJenis: j ? j.Kode_Jenis : 'SM', kodeUnit: r.Kode_Unit }) };
  }));
}

function apiRegistriList_(ctx, d) {
  var th = String(d.tahun || new Date().getFullYear());
  var rows = objs_('Registri_Nomor').filter(function (r) { return str_(r.Waktu).slice(0, 4) === th || str_(r.Nomor_Surat).indexOf(th) >= 0; });
  return ok_(rows.slice(-1000).reverse().map(function (r) { return { nomor: r.Nomor_Surat, idSurat: r.ID_Surat, status: r.Status, waktu: r.Waktu, alasan: r.Alasan_Batal }; }));
}

/** Nomor terakhir yang terpakai tahun ini (untuk Ringkasan Sistem). */
function nomorTerakhir_() {
  var th = String(new Date().getFullYear()), akhir = '';
  objs_('Registri_Nomor').forEach(function (r) { if (r.Status === 'Terpakai' && str_(r.Waktu).slice(0, 4) === th) akhir = r.Nomor_Surat; });
  return akhir;
}
