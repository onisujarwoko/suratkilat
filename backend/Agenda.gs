/**
 * Agenda.gs — Data awal aplikasi (boot), dashboard KPI & grafik, Buku Agenda gabungan,
 * daftar retensi, audit log, ringkasan sistem, dan badge notifikasi.
 */

function cfgPublik_() { var o = {}; PENGATURAN_PUBLIK.forEach(function (k) { o[k] = pengaturan_(k); }); o.KLASIFIKASI = KLASIFIKASI; o.CARA_KIRIM = CARA_KIRIM; return o; }

function masterUntuk_(ctx) {
  var sa = ctx.role === 'superadmin', sap = ctx.role !== 'pemohon';
  return {
    unit: objs_('Unit_Kerja').map(function (u) { return { id: u.ID_Unit, kode: u.Kode_Unit, nama: u.Nama_Unit, idKop: u.ID_Kop_Surat, status: u.Status || 'Aktif' }; }),
    pejabat: objs_('Pejabat').map(function (p) {
      var o = { id: p.ID_Pejabat, nama: p.Nama, jabatan: p.Jabatan, nip: p.NIP, unit: p.ID_Unit, mulai: str_(p.Tanggal_Mulai).slice(0, 10), selesai: str_(p.Tanggal_Selesai).slice(0, 10),
        status: p.Status || 'Aktif', berlaku: p.Status !== 'Nonaktif' && pejabatBerlaku_(p), spesimen: !!p.ID_Spesimen_TTD };
      if (sap) { o.email = emailNorm_(p.Email); o.pin = !!prop_('PIN_' + p.ID_Pejabat); }
      return o;
    }),
    klasifikasi: objs_('Klasifikasi_Arsip').map(function (k) { return { kode: k.Kode_Klasifikasi, uraian: k.Uraian, retensi: Number(k.Masa_Retensi_Aktif_Tahun) || 0, nasib: k.Nasib_Akhir }; }),
    jenis: objs_('Jenis_Surat').map(function (j) { return { id: j.ID_Jenis, nama: j.Nama_Jenis, kode: j.Kode_Jenis, klasDefault: j.Kode_Klasifikasi_Default, tte: j.Perlu_TTE_Tersertifikasi, status: j.Status || 'Aktif' }; }),
    kop: sa ? objs_('Kop_Surat').map(function (k) { return { id: k.ID_Kop, nama: k.Nama, adaFile: !!k.ID_File_Kop }; }) : [],
    template: objs_('Master_Template').map(function (t) {
      var sk = jsonAman_(t.Daftar_Placeholder, { bidang: [] });
      return { id: t.ID_Template, idJenis: t.ID_Jenis, nama: t.Nama_Template, aktif: t.Status_Aktif !== 'Nonaktif', versi: Number(t.Versi) || 0, bidang: (sk.bidang || []).length, diperbarui: t.Diperbarui };
    }),
    pengguna: sap ? objs_('Pengguna').map(function (u) { return { email: emailNorm_(u.Email), nama: u.Nama, peran: normPeran_(u.Peran), unit: u.ID_Unit, status: u.Status || 'Aktif' }; }) : []
  };
}

function apiBoot_(ctx, d) {
  if (ctx.role === 'superadmin' && d.origin && !pengaturan_('URL_FRONTEND') && /^https:\/\/[^\s]+$/.test(String(d.origin))) {
    setPengaturan_('URL_FRONTEND', String(d.origin).replace(/\/+$/, '').slice(0, 200));
  }
  if (ctx.role === 'superadmin') CacheService.getScriptCache().put('adm_aktif', '1', 1800);
  return ok_({ me: meObj_(ctx), cfg: cfgPublik_(), master: masterUntuk_(ctx), badge: hitungBadge_(ctx), sistem: ringkasSistem_(), server: sekarang_() });
}

function hitungBadge_(ctx) {
  var e = emailNorm_(ctx.email), now = hariIni_(), b = { persetujuan: 0, disposisi: 0, dispoTelat: 0, draf: 0, masukBaru: 0 };
  var pjSaya = ctx.role === 'approver' ? pejabatByEmail_(e) : null;
  objs_('Surat_Keluar').forEach(function (s) {
    if (s.Status === 'Diajukan' && pjSaya && s.ID_Pejabat === pjSaya.ID_Pejabat) b.persetujuan++;
    if ((s.Status === 'Draf' || s.Status === 'Revisi') && emailNorm_(s.Pemohon_Email) === e) b.draf++;
  });
  objs_('Disposisi').forEach(function (x) {
    if (emailNorm_(x.Kepada) === e && x.Status_Tindak_Lanjut !== 'Selesai') { b.disposisi++; if (x.Batas_Waktu && str_(x.Batas_Waktu).slice(0, 10) < now) b.dispoTelat++; }
  });
  if (ctx.role === 'approver') objs_('Surat_Masuk').forEach(function (m) { if (m.Status === 'Baru') b.masukBaru++; });
  return b;
}
function apiBadge_(ctx) { return ok_(hitungBadge_(ctx)); }

// ============================================================ Ringkasan sistem (cache 10 menit)
function ringkasSistem_() {
  var key = 'sys_' + ver_('sys'), c = CacheX.get(key);
  if (c) return c;
  var o = { nomorTerakhir: '', driveTerpakai: 0, driveBatas: 0, backupTerakhir: prop_('BACKUP_TERAKHIR'), keepWarm: prop_('KEEP_WARM') !== 'off' };
  try { o.nomorTerakhir = nomorTerakhir_(); } catch (e) { }
  try { o.driveTerpakai = DriveApp.getStorageUsed(); o.driveBatas = DriveApp.getStorageLimit(); } catch (e) { }
  CacheX.put(key, o, 600);
  return o;
}
function apiRingkasSistem_() { return ok_(ringkasSistem_()); }

// ============================================================ Dashboard
function apiDashData_(ctx, d) {
  var th = Number(d.tahun) || new Date().getFullYear(), e = emailNorm_(ctx.email), now = new Date(), hari = hariIni_();
  var pemohon = ctx.role === 'pemohon', peringatan = Number(pengaturan_('RETENSI_PERINGATAN_HARI')) || 90;
  var bulanIni = fmt_(now, 'yyyy-MM'), bl = new Date(now.getFullYear(), now.getMonth() - 1, 1), bulanLalu = fmt_(bl, 'yyyy-MM');
  var perBulan = { keluar: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], masuk: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  var jamTtd = [[], [], [], [], [], [], [], [], [], [], [], []], jenisHit = {}, klasHit = { 'Biasa': 0, 'Terbatas': 0, 'Rahasia': 0, 'Sangat Rahasia': 0 };
  var q = { persetujuan: 0, persetujuanAvatar: [], disposisi: 0, dispoDekat: 0, draf: 0, drafTerakhir: '', retensi: 0, retensiLewat: 0 };
  var kpi = { keluarBulanIni: 0, keluarBulanLalu: 0, tertunda: 0, rataJam: 0, tepatWaktu: null, dispoTelat: 0, totalTahun: 0 };
  var pjSaya = ctx.role === 'approver' ? pejabatByEmail_(e) : null, semuaJam = [], terbaru = [];
  var terbit = { 'Ditandatangani': 1, 'Dikirim': 1, 'Diarsipkan': 1 };

  objs_('Surat_Keluar').forEach(function (s) {
    var milik = emailNorm_(s.Pemohon_Email) === e;
    if (pemohon && !milik) return;
    var a = aksesKeluar_(ctx, s); if (!a.daftar) return;
    if (s.Status === 'Draf' || s.Status === 'Revisi') { if (milik) { q.draf++; if (str_(s.Diubah_Pada) > q.drafTerakhir) q.drafTerakhir = str_(s.Diubah_Pada); } }
    if (s.Status === 'Diajukan') {
      kpi.tertunda++;
      if ((pjSaya && s.ID_Pejabat === pjSaya.ID_Pejabat) || ctx.role === 'superadmin' || (pemohon && milik)) { q.persetujuan++; var nmP = namaPengguna_(s.Pemohon_Email); if (q.persetujuanAvatar.length < 3 && q.persetujuanAvatar.indexOf(nmP) < 0) q.persetujuanAvatar.push(nmP); }
    }
    var tgl = str_(s.Tanggal || s.Dibuat_Pada);
    if (terbit[s.Status]) {
      if (tgl.slice(0, 7) === bulanIni) kpi.keluarBulanIni++;
      if (tgl.slice(0, 7) === bulanLalu) kpi.keluarBulanLalu++;
      if (Number(tgl.slice(0, 4)) === th) {
        kpi.totalTahun++; perBulan.keluar[Number(tgl.slice(5, 7)) - 1]++;
        var nj = (jenisById_(s.ID_Jenis) || {}).Nama_Jenis || 'Lainnya'; jenisHit[nj] = (jenisHit[nj] || 0) + 1;
        klasHit[s.Klasifikasi_Keamanan || 'Biasa'] = (klasHit[s.Klasifikasi_Keamanan || 'Biasa'] || 0) + 1;
      }
      if (!pemohon && s.Tanggal_Jatuh_Retensi) { var sisa = selisihHari_(s.Tanggal_Jatuh_Retensi, hari); if (sisa !== null && sisa <= peringatan) { q.retensi++; if (sisa < 0) q.retensiLewat++; } }
    }
    if (s.Diajukan_Pada && s.Disetujui_Pada && Number(str_(s.Disetujui_Pada).slice(0, 4)) === th) {
      var jam = (keTanggal_(s.Disetujui_Pada) - keTanggal_(s.Diajukan_Pada)) / 36e5;
      if (jam >= 0) { jamTtd[Number(str_(s.Disetujui_Pada).slice(5, 7)) - 1].push(jam); semuaJam.push(jam); }
    }
    terbaru.push(ringkasKeluar_(s, a));
  });

  var semuaDispo = objs_('Disposisi'), dispoPer = {}, tepat = 0, selesaiBerbatas = 0;
  var dispoBulan = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function () { return { Belum: 0, Sebagian: 0, Selesai: 0 }; });
  semuaDispo.forEach(function (x) { (dispoPer[x.ID_SuratMasuk] = dispoPer[x.ID_SuratMasuk] || []).push(x); });
  semuaDispo.forEach(function (x) {
    var mine = emailNorm_(x.Kepada) === e;
    if (pemohon && !mine) return;
    var st = x.Status_Tindak_Lanjut || 'Belum', batas = str_(x.Batas_Waktu).slice(0, 10);
    if (mine && st !== 'Selesai') { q.disposisi++; if (batas && selisihHari_(batas, hari) <= 2) q.dispoDekat++; }
    if (st !== 'Selesai' && batas && batas < hari) kpi.dispoTelat++;
    if (st === 'Selesai' && batas) { selesaiBerbatas++; if (str_(x.Waktu_Selesai).slice(0, 10) <= batas) tepat++; }
    if (Number(str_(x.Dibuat_Pada).slice(0, 4)) === th) dispoBulan[Number(str_(x.Dibuat_Pada).slice(5, 7)) - 1][st] = (dispoBulan[Number(str_(x.Dibuat_Pada).slice(5, 7)) - 1][st] || 0) + 1;
  });
  kpi.tepatWaktu = selesaiBerbatas ? Math.round(tepat / selesaiBerbatas * 1000) / 10 : null;

  objs_('Surat_Masuk').forEach(function (m) {
    var dp = dispoPer[m.ID_SuratMasuk] || [], a = aksesMasuk_(ctx, m, dp);
    if (!a.daftar) return;
    var tgl = str_(m.Tanggal_Terima);
    if (Number(tgl.slice(0, 4)) === th) { perBulan.masuk[Number(tgl.slice(5, 7)) - 1]++; klasHit[m.Klasifikasi_Keamanan || 'Biasa'] = (klasHit[m.Klasifikasi_Keamanan || 'Biasa'] || 0) + 1; }
    if (!pemohon && m.Tanggal_Jatuh_Retensi && m.Status !== 'Baru') { var sisa = selisihHari_(m.Tanggal_Jatuh_Retensi, hari); if (sisa !== null && sisa <= peringatan) { q.retensi++; if (sisa < 0) q.retensiLewat++; } }
    terbaru.push(ringkasMasuk_(m, a, dp));
  });

  kpi.rataJam = semuaJam.length ? Math.round(semuaJam.reduce(function (a, b) { return a + b; }, 0) / semuaJam.length * 10) / 10 : 0;
  terbaru.sort(function (a, b) { return str_(b.diubah || b.dibuat) < str_(a.diubah || a.dibuat) ? -1 : 1; });
  return ok_({
    tahun: th, quick: q, kpi: kpi,
    grafik: {
      perBulan: perBulan,
      waktuTtd: jamTtd.map(function (l) { return l.length ? Math.round(l.reduce(function (a, b) { return a + b; }, 0) / l.length * 10) / 10 : 0; }),
      jenis: Object.keys(jenisHit).map(function (k) { return { label: k, nilai: jenisHit[k] }; }).sort(function (a, b) { return b.nilai - a.nilai; }),
      klasifikasi: Object.keys(klasHit).map(function (k) { return { label: k, nilai: klasHit[k] }; }),
      dispoStatus: dispoBulan
    },
    terbaru: terbaru.slice(0, 8)
  });
}

// ============================================================ Buku agenda gabungan
function apiAgendaList_(ctx, d) {
  var th = String(d.tahun || new Date().getFullYear()), out = [], dispoPer = {};
  objs_('Surat_Keluar').forEach(function (s) {
    if (s.Status === 'Draf' || s.Status === 'Revisi') return;
    if (str_(s.Tanggal || s.Diajukan_Pada || s.Dibuat_Pada).slice(0, 4) !== th) return;
    var a = aksesKeluar_(ctx, s); if (a.daftar) out.push(ringkasKeluar_(s, a));
  });
  objs_('Disposisi').forEach(function (x) { (dispoPer[x.ID_SuratMasuk] = dispoPer[x.ID_SuratMasuk] || []).push(x); });
  objs_('Surat_Masuk').forEach(function (m) {
    if (str_(m.Tanggal_Terima).slice(0, 4) !== th) return;
    var dp = dispoPer[m.ID_SuratMasuk] || [], a = aksesMasuk_(ctx, m, dp); if (a.daftar) out.push(ringkasMasuk_(m, a, dp));
  });
  out.sort(function (a, b) { return (b.tanggal + str_(b.dibuat)) < (a.tanggal + str_(a.dibuat)) ? -1 : 1; });
  return ok_({ tahun: th, baris: out });
}

function apiRetensiList_(ctx) {
  var hari = hariIni_(), klas = {}, out = [];
  objs_('Klasifikasi_Arsip').forEach(function (k) { klas[k.Kode_Klasifikasi] = k; });
  function dorong(t, id, nomor, perihal, kode, kls, status, jatuh, tgl) {
    if (!jatuh) return;
    var k = klas[kode] || {};
    out.push({ t: t, id: id, nomor: nomor, perihal: perihal, kodeKlas: kode, uraian: k.Uraian || '', nasib: k.Nasib_Akhir || '', retensiTahun: Number(k.Masa_Retensi_Aktif_Tahun) || 0,
      klas: kls, status: status, tanggal: str_(tgl).slice(0, 10), jatuh: str_(jatuh).slice(0, 10), sisa: selisihHari_(jatuh, hari) });
  }
  objs_('Surat_Keluar').forEach(function (s) {
    var a = aksesKeluar_(ctx, s); if (!a.daftar) return;
    dorong('K', s.ID_Surat, s.Nomor_Surat, a.lihat ? s.Perihal : '•••', s.Kode_Klasifikasi, s.Klasifikasi_Keamanan, s.Status, s.Tanggal_Jatuh_Retensi, s.Tanggal);
  });
  objs_('Surat_Masuk').forEach(function (m) {
    var a = aksesMasuk_(ctx, m); if (!a.daftar) return;
    dorong('M', m.ID_SuratMasuk, m.Nomor_Agenda, a.lihat ? m.Perihal : '•••', m.Kode_Klasifikasi, m.Klasifikasi_Keamanan, m.Status, m.Tanggal_Jatuh_Retensi, m.Tanggal_Terima);
  });
  out.sort(function (a, b) { return a.jatuh < b.jatuh ? -1 : 1; });
  return ok_({ baris: out, peringatanHari: Number(pengaturan_('RETENSI_PERINGATAN_HARI')) || 90 });
}

function apiAuditList_(ctx, d) {
  var batas = Math.min(2000, Math.max(50, Number(d.limit) || 500)), sh = sh_('Log_Audit'), last = sh.getLastRow();
  if (last < 2) return ok_([]);
  var mulai = Math.max(2, last - batas + 1), v = sh.getRange(mulai, 1, last - mulai + 1, 5).getValues();
  return ok_(v.reverse().map(function (r) { return { waktu: str_(normSel_(r[0])), email: r[1], aksi: r[2], id: r[3], detail: r[4] }; }));
}
