/**
 * Master.gs — CRUD master data (unit, pejabat, klasifikasi, jenis surat, kop, pengguna, penomoran),
 * unggah spesimen TTD & kop, dan pengaturan instansi. Data tidak dihapus — dinonaktifkan.
 */
var MASTER_PETA = {
  unit: { sheet: 'Unit_Kerja', id: 'ID_Unit', awalan: 'u' },
  pejabat: { sheet: 'Pejabat', id: 'ID_Pejabat', awalan: 'pj' },
  klasifikasi: { sheet: 'Klasifikasi_Arsip', id: 'Kode_Klasifikasi' },
  jenis: { sheet: 'Jenis_Surat', id: 'ID_Jenis', awalan: 'j' },
  kop: { sheet: 'Kop_Surat', id: 'ID_Kop', awalan: 'kop' },
  pengguna: { sheet: 'Pengguna', id: 'Email' },
  penomoran: { sheet: 'Konfigurasi_Penomoran', id: 'ID' }
};
function statusAN_(v) { return v === 'Nonaktif' || v === false ? 'Nonaktif' : 'Aktif'; }

function apiMasterSimpan_(ctx, d) {
  var peta = MASTER_PETA[d.jenis]; if (!peta) return fail_('Jenis master tidak dikenal.');
  var b = d.baris || {}, id = str_(b.id), lama = id ? cari_(peta.sheet, id) : null, p = {};
  if (id && !lama && d.jenis !== 'klasifikasi' && d.jenis !== 'pengguna') return fail_('Data tidak ditemukan.');
  var unik = function (kolom, nilai, label) {
    var dup = objs_(peta.sheet).some(function (r) { return str_(r[kolom]).toLowerCase() === str_(nilai).toLowerCase() && str_(r[peta.id]) !== id; });
    if (dup) tolak_(label + ' "' + nilai + '" sudah dipakai.');
  };
  switch (d.jenis) {
    case 'unit':
      p.Kode_Unit = bersih_(b.kode, 12).toUpperCase(); p.Nama_Unit = bersih_(b.nama, 150); p.ID_Kop_Surat = str_(b.idKop); p.Status = statusAN_(b.status);
      if (!/^[A-Z0-9.\-]{1,12}$/.test(p.Kode_Unit)) return fail_('Kode unit hanya huruf/angka (maks 12).');
      if (!p.Nama_Unit) return fail_('Nama unit wajib diisi.');
      unik('Kode_Unit', p.Kode_Unit, 'Kode unit'); break;
    case 'pejabat':
      p.Nama = bersih_(b.nama, 150); p.Jabatan = bersih_(b.jabatan, 150); p.NIP = bersih_(b.nip, 40); p.ID_Unit = str_(b.unit);
      p.Email = emailNorm_(b.email); p.Tanggal_Mulai = str_(b.mulai).slice(0, 10); p.Tanggal_Selesai = str_(b.selesai).slice(0, 10); p.Status = statusAN_(b.status);
      if (!p.Nama || !p.Jabatan) return fail_('Nama dan jabatan wajib diisi.');
      if (!emailValid_(p.Email)) return fail_('Email pejabat wajib valid (dipakai untuk login persetujuan).');
      if (p.Tanggal_Selesai && p.Tanggal_Mulai && p.Tanggal_Selesai < p.Tanggal_Mulai) return fail_('Tanggal selesai tidak boleh sebelum tanggal mulai.');
      if (p.ID_Unit && !unitById_(p.ID_Unit)) return fail_('Unit tidak valid.'); break;
    case 'klasifikasi':
      p.Kode_Klasifikasi = bersih_(b.kode, 30).toUpperCase(); p.Uraian = bersih_(b.uraian, 200);
      p.Masa_Retensi_Aktif_Tahun = Math.max(0, Math.min(100, parseInt(b.retensi, 10) || 0)); p.Nasib_Akhir = b.nasib === 'Permanen' ? 'Permanen' : 'Musnah';
      if (!p.Kode_Klasifikasi || !p.Uraian) return fail_('Kode dan uraian wajib diisi.');
      if (lama && p.Kode_Klasifikasi !== str_(lama.Kode_Klasifikasi)) return fail_('Kode klasifikasi tidak dapat diubah. Buat kode baru.');
      if (!lama) { unik('Kode_Klasifikasi', p.Kode_Klasifikasi, 'Kode klasifikasi'); id = ''; } break;
    case 'jenis':
      p.Nama_Jenis = bersih_(b.nama, 100); p.Kode_Jenis = bersih_(b.kode, 12).toUpperCase(); p.Kode_Klasifikasi_Default = str_(b.klasDefault);
      p.Perlu_TTE_Tersertifikasi = b.tte === 'Ya' ? 'Ya' : 'Tidak'; p.Status = statusAN_(b.status);
      if (!p.Nama_Jenis || !/^[A-Z0-9.\-]{1,12}$/.test(p.Kode_Jenis)) return fail_('Nama dan kode jenis (huruf/angka) wajib diisi.');
      if (!klasById_(p.Kode_Klasifikasi_Default)) return fail_('Pilih kode klasifikasi bawaan.');
      unik('Kode_Jenis', p.Kode_Jenis, 'Kode jenis'); break;
    case 'kop':
      p.Nama = bersih_(b.nama, 120); if (!p.Nama) return fail_('Nama kop wajib diisi.'); break;
    case 'pengguna':
      p.Email = emailNorm_(b.email); p.Nama = bersih_(b.nama, 120); p.Peran = SEMUA_PERAN.indexOf(b.peran) >= 0 ? b.peran : 'pemohon'; p.ID_Unit = str_(b.unit); p.Status = statusAN_(b.status);
      if (!emailValid_(p.Email)) return fail_('Email tidak valid.');
      if (!p.Nama) return fail_('Nama wajib diisi.');
      lama = penggunaByEmail_(p.Email);
      if (lama && !d.ubah) return fail_('Email ' + p.Email + ' sudah terdaftar.');
      if (lama && emailNorm_(ctx.email) === p.Email && (p.Peran !== 'superadmin' || p.Status !== 'Aktif')) return fail_('Anda tidak dapat menurunkan peran atau menonaktifkan akun Anda sendiri.');
      if (lama && normPeran_(lama.Peran) === 'superadmin' && (p.Peran !== 'superadmin' || p.Status !== 'Aktif')) {
        var sisa = objs_('Pengguna').filter(function (u) { return normPeran_(u.Peran) === 'superadmin' && u.Status === 'Aktif' && emailNorm_(u.Email) !== p.Email; }).length;
        if (!sisa) return fail_('Harus ada minimal satu Superadmin aktif.');
      }
      id = lama ? lama.Email : '';
      if (lama && (normPeran_(lama.Peran) !== p.Peran || p.Status !== 'Aktif')) revokeAll_(p.Email);
      break;
    case 'penomoran':
      if (!lama) return fail_('Konfigurasi penomoran tidak ditemukan.');
      p.Format = bersih_(b.format, 120); p.Nomor_Terakhir = Math.max(0, parseInt(b.terakhir, 10) || 0); p.Tahun = parseInt(b.tahun, 10) || new Date().getFullYear();
      if (p.Format.indexOf('{no}') < 0) return fail_('Format wajib memuat {no}.'); break;
  }
  var baru = !(lama && id);
  if (baru) {
    if (peta.awalan) p[peta.id] = uuid_(peta.awalan);
    if (d.jenis === 'pengguna') p.Dibuat_Pada = sekarang_();
    tambah_(peta.sheet, p);
  } else ubah_(peta.sheet, id, p);
  if (d.jenis === 'pengguna') _TBL = {};
  audit_(ctx, baru ? 'MASTER_DITAMBAH' : 'MASTER_DIUBAH', d.jenis + ':' + (p[peta.id] || id), JSON.stringify(redaksi_(p)).slice(0, 300));
  return ok_({ master: masterUntuk_(ctx) }, 'Tersimpan.');
}

/** Unggah spesimen TTD (PNG transparan disarankan) atau gambar kop surat. */
function apiMasterUnggah_(ctx, d) {
  if (!d.berkas || !d.berkas.b64) return fail_('Pilih berkas gambar.');
  if (String(d.berkas.mime).indexOf('image/') !== 0) return fail_('Spesimen/kop harus berupa gambar (PNG/JPG).');
  var folder = DriveApp.getFolderById(prop_('FOLDER_KOP'));
  if (d.jenis === 'spesimen') {
    var pj = pejabatById_(d.id); if (!pj) return fail_('Pejabat tidak ditemukan.');
    var f = simpanUnggahan_(d.berkas, folder, 'Spesimen TTD ' + pj.Nama);
    if (pj.ID_Spesimen_TTD) { try { DriveApp.getFileById(pj.ID_Spesimen_TTD).setTrashed(true); } catch (e) { } }
    ubah_('Pejabat', pj.ID_Pejabat, { ID_Spesimen_TTD: f.getId() });
    audit_(ctx, 'SPESIMEN_DIUNGGAH', pj.ID_Pejabat, pj.Nama);
  } else if (d.jenis === 'kop') {
    var k = cari_('Kop_Surat', d.id); if (!k) return fail_('Kop tidak ditemukan.');
    var f2 = simpanUnggahan_(d.berkas, folder, 'Kop ' + k.Nama);
    ubah_('Kop_Surat', k.ID_Kop, { ID_File_Kop: f2.getId() });
    audit_(ctx, 'KOP_DIUNGGAH', k.ID_Kop, k.Nama);
  } else return fail_('Jenis unggahan tidak dikenal.');
  return ok_({ master: masterUntuk_(ctx) }, 'Gambar tersimpan.');
}

function apiMasterGambar_(ctx, d) {
  var fid = '';
  if (d.jenis === 'spesimen') { var pj = pejabatById_(d.id); fid = pj && pj.ID_Spesimen_TTD; }
  if (d.jenis === 'kop') { var k = cari_('Kop_Surat', d.id); fid = k && k.ID_File_Kop; }
  if (!fid) return fail_('Belum ada gambar.');
  var b = DriveApp.getFileById(fid).getBlob();
  return ok_({ b64: Utilities.base64Encode(b.getBytes()), mime: b.getContentType() });
}

function apiPenggunaList_() { return ok_(objs_('Pengguna').map(function (u) { return { email: emailNorm_(u.Email), nama: u.Nama, peran: normPeran_(u.Peran), unit: u.ID_Unit, status: u.Status, dibuat: u.Dibuat_Pada }; })); }

// ============================================================ Pengaturan instansi & keamanan
function apiPengaturanGet_() {
  var semua = pengaturanSemua_();
  return ok_({
    pengaturan: PENGATURAN_BAWAAN.map(function (p) { return { kunci: p[0], nilai: semua[p[0]], ket: p[2] }; }),
    keamanan: { clientIdAda: !!prop_('GOOGLE_CLIENT_ID'), clientId: samarkan_(prop_('GOOGLE_CLIENT_ID')), daruratUser: prop_('EMERGENCY_USER') || 'darurat' }
  });
}
function apiPengaturanSimpan_(ctx, d) {
  var izin = {}; PENGATURAN_BAWAAN.forEach(function (p) { izin[p[0]] = p; });
  var berubah = [];
  Object.keys(d.nilai || {}).forEach(function (k) {
    if (!izin[k]) return;
    var v = bersih_(d.nilai[k], 400);
    if (k === 'NOMOR_SAAT' && ['ajukan', 'setujui'].indexOf(v) < 0) tolak_('NOMOR_SAAT harus "ajukan" atau "setujui".');
    if (k === 'URL_FRONTEND' && v && !/^https:\/\/\S+$/.test(v)) tolak_('URL aplikasi harus diawali https://');
    if (/_HARI$|_MB$|_PAD$/.test(k) && v && !/^\d+$/.test(v)) tolak_(k + ' harus berupa angka.');
    if (/^FORMAT_/.test(k) && v.indexOf('{no}') < 0) tolak_(k + ' wajib memuat {no}.');
    if (str_(pengaturan_(k)) !== v) { setPengaturan_(k, k === 'URL_FRONTEND' ? v.replace(/\/+$/, '') : v, izin[k][2]); berubah.push(k); }
  });
  if (berubah.length) audit_(ctx, 'PENGATURAN_DIUBAH', berubah.join(', '), '');
  return ok_({ cfg: cfgPublik_() }, berubah.length ? 'Pengaturan tersimpan.' : 'Tidak ada perubahan.');
}
