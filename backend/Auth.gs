/**
 * Auth.gs — Login Google (ID token diverifikasi di server), akses darurat terkunci,
 * PIN pejabat (hash + salt di Script Properties), rahasia ber-allowlist, rotasi.
 */

function apiAuthConfig_() {
  return ok_({
    googleClientId: prop_('GOOGLE_CLIENT_ID'),
    institusi: pengaturan_('INSTITUSI_NAMA'), singkat: pengaturan_('INSTITUSI_SINGKAT'),
    app: APP_NAME, versi: APP_VERSION
  });
}

function meObj_(ctx) {
  var pj = ctx.darurat ? null : pejabatByEmail_(ctx.email);
  return {
    email: ctx.email, nama: ctx.nama, role: ctx.role, labelPeran: LABEL_PERAN[ctx.role], unit: ctx.unit || '', darurat: !!ctx.darurat,
    pejabat: pj ? { id: pj.ID_Pejabat, nama: pj.Nama, jabatan: pj.Jabatan, pinAda: !!prop_('PIN_' + pj.ID_Pejabat), spesimenAda: !!pj.ID_Spesimen_TTD } : null
  };
}

function verifyGoogleIdToken_(idToken) {
  var cid = prop_('GOOGLE_CLIENT_ID');
  if (!cid) tolak_('Login Google belum diaktifkan. Masuk dengan akses darurat lalu isi Client ID di Pengaturan → Keamanan.');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) tolak_('Token Google tidak valid atau kedaluwarsa. Coba masuk lagi.');
  var p = JSON.parse(r.getContentText());
  if (p.aud !== cid) tolak_('Token Google bukan untuk aplikasi ini.');
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(p.iss) === -1) tolak_('Penerbit token tidak dikenal.');
  if (String(p.email_verified) !== 'true') tolak_('Email Google belum terverifikasi.');
  if (Number(p.exp) * 1000 < Date.now()) tolak_('Token Google kedaluwarsa.');
  return { email: emailNorm_(p.email), nama: p.name || '', foto: p.picture || '' };
}

function apiAuthGoogle_(ctx, d) {
  var g = verifyGoogleIdToken_(String(d.idToken || ''));
  var u = penggunaByEmail_(g.email);
  if (!u) { audit_({ email: g.email }, 'LOGIN_DITOLAK', g.email, 'Email tidak terdaftar'); return fail_('Email ' + g.email + ' belum terdaftar di SuratKilat. Hubungi Admin Tata Usaha.'); }
  if (u.Status !== 'Aktif') { audit_({ email: g.email }, 'LOGIN_DITOLAK', g.email, 'Akun nonaktif'); return fail_('Akun Anda dinonaktifkan. Hubungi Admin Tata Usaha.'); }
  var c = { email: emailNorm_(u.Email), role: normPeran_(u.Peran), nama: u.Nama || g.nama, unit: u.ID_Unit };
  audit_(c, 'LOGIN', c.email, 'Google');
  return ok_({ token: buatSesi_(c.email, c.role, c.nama, false), me: meObj_(c), foto: g.foto });
}

function apiAuthDarurat_(ctx, d) {
  var c = CacheService.getScriptCache(), kunci = Number(prop_('DARURAT_KUNCI_SAMPAI') || 0);
  if (kunci > Date.now()) return fail_('Akses darurat dikunci sementara. Coba lagi ' + Math.ceil((kunci - Date.now()) / 60000) + ' menit lagi.', { code: 'LOCKED' });
  var user = prop_('EMERGENCY_USER'), hash = prop_('EMERGENCY_PASS_HASH'), salt = prop_('EMERGENCY_SALT');
  if (!user || !hash || !salt) return fail_('Akses darurat belum dikonfigurasi. Jalankan setupAppEnvironment().');
  var ok = samaAman_(String(d.username || ''), user) && samaAman_(hashPass_(String(d.password || ''), salt), hash);
  if (!ok) {
    var n = Number(c.get('darurat_gagal') || 0) + 1;
    c.put('darurat_gagal', String(n), 900);
    if (n >= 5) { setProp_('DARURAT_KUNCI_SAMPAI', String(Date.now() + 15 * 60000)); c.remove('darurat_gagal'); }
    audit_({ email: 'darurat' }, 'LOGIN_DARURAT_GAGAL', 'Keamanan', 'Percobaan ke-' + n);
    Utilities.sleep(600);
    return fail_('Nama pengguna atau kata sandi salah.' + (n >= 3 && n < 5 ? ' Sisa percobaan: ' + (5 - n) + '.' : n >= 5 ? ' Akses dikunci 15 menit.' : ''));
  }
  c.remove('darurat_gagal');
  var me = { email: 'darurat', role: 'superadmin', nama: 'Akses Darurat', darurat: true };
  audit_(me, 'LOGIN_DARURAT', 'Keamanan', 'Akses darurat dipakai');
  return ok_({ token: buatSesi_('darurat', 'superadmin', 'Akses Darurat', true), me: meObj_(me) });
}

function apiLogout_(ctx) {
  if (ctx.sig) CacheService.getScriptCache().put('rvt_' + ctx.sig.slice(0, 40), '1', SESI_JAM * 3600 > 21600 ? 21600 : SESI_JAM * 3600);
  audit_(ctx, 'LOGOUT', ctx.email, '');
  return ok_(null, 'Anda telah keluar.');
}
function apiKeluarSemua_(ctx) { revokeAll_(ctx.email); audit_(ctx, 'KELUAR_SEMUA_PERANGKAT', ctx.email, ''); return ok_(null, 'Semua sesi di perangkat lain diakhiri. Silakan masuk kembali.'); }

// ============================================================ PIN pejabat
function pinData_(idPejabat) { var v = prop_('PIN_' + idPejabat); if (!v) return null; var p = v.split(':'); return { salt: p[0], hash: p.slice(1).join(':') }; }

function apiPinAtur_(ctx, d) {
  var pj = pejabatByEmail_(ctx.email);
  if (!pj) return fail_('Akun Anda tidak terdaftar sebagai pejabat aktif di Master Data → Pejabat.');
  var baru = String(d.pinBaru || '');
  if (!/^\d{6}$/.test(baru)) return fail_('PIN harus 6 angka.');
  if (/^(\d)\1{5}$/.test(baru) || '0123456789'.indexOf(baru) >= 0 || '9876543210'.indexOf(baru) >= 0) return fail_('PIN terlalu mudah ditebak. Hindari angka berulang atau berurutan.');
  var lama = pinData_(pj.ID_Pejabat);
  if (lama) { var cek = cekPin_(pj, String(d.pinLama || '')); if (!cek.ok) return fail_(cek.pesan); }
  var salt = Utilities.getUuid();
  setProp_('PIN_' + pj.ID_Pejabat, salt + ':' + hashPass_(baru, salt));
  ubah_('Pejabat', pj.ID_Pejabat, { Hash_PIN: 'Tersimpan di Script Properties · ' + hariIni_(), Salt: '—' });
  audit_(ctx, 'PIN_DIATUR', pj.ID_Pejabat, lama ? 'PIN diganti' : 'PIN dibuat');
  return ok_({ pinAda: true }, 'PIN tersimpan.');
}

/** Verifikasi PIN dengan batas 5x gagal → kunci 15 menit. */
function cekPin_(pj, pin) {
  var c = CacheService.getScriptCache(), kKunci = 'pin_kunci_' + pj.ID_Pejabat, kGagal = 'pin_gagal_' + pj.ID_Pejabat;
  var sampai = Number(c.get(kKunci) || 0);
  if (sampai > Date.now()) return { ok: false, pesan: 'PIN terkunci karena 5 kali salah. Coba lagi ' + Math.ceil((sampai - Date.now()) / 60000) + ' menit lagi.', kunci: true };
  var pd = pinData_(pj.ID_Pejabat);
  if (!pd) return { ok: false, pesan: 'Anda belum membuat PIN. Buka Pengaturan → PIN Persetujuan.', belumAda: true };
  if (/^\d{6}$/.test(pin) && samaAman_(hashPass_(pin, pd.salt), pd.hash)) { c.remove(kGagal); return { ok: true }; }
  var n = Number(c.get(kGagal) || 0) + 1;
  if (n >= PIN_MAKS_GAGAL) { c.put(kKunci, String(Date.now() + PIN_KUNCI_MENIT * 60000), PIN_KUNCI_MENIT * 60); c.remove(kGagal); }
  else c.put(kGagal, String(n), PIN_KUNCI_MENIT * 60);
  Utilities.sleep(400);
  return { ok: false, pesan: n >= PIN_MAKS_GAGAL ? 'PIN salah 5 kali. Persetujuan dikunci ' + PIN_KUNCI_MENIT + ' menit.' : 'PIN salah. Sisa percobaan ' + (PIN_MAKS_GAGAL - n) + ' dari ' + PIN_MAKS_GAGAL + '.', sisa: PIN_MAKS_GAGAL - n };
}

// ============================================================ Rahasia lewat dashboard (allowlist)
var RAHASIA_DASHBOARD = {
  GOOGLE_CLIENT_ID: { pola: /\.apps\.googleusercontent\.com$/, pesan: 'Client ID harus berakhiran .apps.googleusercontent.com', maks: 200 }
};
function apiRahasiaSimpan_(ctx, d) {
  var k = String(d.kunci || ''), aturan = RAHASIA_DASHBOARD[k];
  if (!aturan) return fail_('Kunci tidak diizinkan.');
  if (d.nilai === '__HAPUS__') delProp_(k);
  else {
    var v = String(d.nilai || '').trim();
    if (!v) return fail_('Nilai kosong — tidak ada yang diubah.');
    if (aturan.pola && !aturan.pola.test(v)) return fail_(aturan.pesan || 'Format tidak valid.');
    setProp_(k, v.slice(0, aturan.maks || 500));
  }
  audit_(ctx, 'RAHASIA_DIUBAH', k, d.nilai === '__HAPUS__' ? 'dihapus' : 'diperbarui');
  return ok_({ kunci: k, ada: !!prop_(k), samar: samarkan_(prop_(k)) }, 'Tersimpan.');
}

function apiDaruratGanti_(ctx, d) {
  var baru = String(d.sandiBaru || '');
  if (baru.length < 12 || !/\d/.test(baru) || !/[A-Za-z]/.test(baru)) return fail_('Sandi baru minimal 12 karakter dan memuat huruf serta angka.');
  if (ctx.darurat) {
    var salt0 = prop_('EMERGENCY_SALT');
    if (!samaAman_(hashPass_(String(d.sandiLama || ''), salt0), prop_('EMERGENCY_PASS_HASH'))) return fail_('Sandi lama salah.');
  }
  var salt = Utilities.getUuid();
  setProps_({ EMERGENCY_USER: prop_('EMERGENCY_USER') || 'darurat', EMERGENCY_SALT: salt, EMERGENCY_PASS_HASH: hashPass_(baru, salt) });
  revokeAll_('darurat');
  audit_(ctx, 'DARURAT_DIROTASI', 'Keamanan', 'Sandi akses darurat diganti');
  return ok_(null, 'Sandi akses darurat diganti. Sesi darurat lama sudah dicabut.');
}

function setupRahasia_() {
  secret_();
  if (!prop_('EMERGENCY_PASS_HASH')) {
    var sandi = sandiAcak_(16), salt = Utilities.getUuid();
    setProps_({ EMERGENCY_USER: 'darurat', EMERGENCY_SALT: salt, EMERGENCY_PASS_HASH: hashPass_(sandi, salt) });
    Logger.log('🔐 AKSES DARURAT (catat sekarang — hanya tampil sekali, ganti setelah login pertama)');
    Logger.log('   Nama pengguna : darurat');
    Logger.log('   Kata sandi    : ' + sandi);
    return true;
  }
  return false;
}

/** Jalankan manual dari editor bila sandi darurat hilang. */
function resetAksesDarurat() {
  var p = sandiAcak_(16), salt = Utilities.getUuid();
  setProps_({ EMERGENCY_USER: 'darurat', EMERGENCY_SALT: salt, EMERGENCY_PASS_HASH: hashPass_(p, salt) });
  delProp_('DARURAT_KUNCI_SAMPAI'); revokeAll_('darurat');
  Logger.log('🔐 Akses darurat baru → nama pengguna: darurat · kata sandi: ' + p);
}
/** Jalankan manual bila curiga token bocor: semua orang harus login ulang. */
function rotasiSecretSesi() { setProp_('SESSION_SECRET', acak_(64)); Logger.log('✅ SESSION_SECRET dirotasi — semua sesi berakhir.'); }
