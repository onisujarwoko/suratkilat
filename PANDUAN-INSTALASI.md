# Panduan Instalasi SuratKilat v1.0.0

Sistem Manajemen Persuratan Otomatis & Arsip Digital — Google Apps Script (backend REST API) + GitHub Pages (frontend PWA).

```
suratkilat/
├── backend/      17 berkas .gs + appsscript.json  → ditempel ke Google Apps Script
├── frontend/     index.html, verifikasi.html, css/, js/, icons/, manifest.json, sw.js → diunggah ke GitHub Pages
└── PANDUAN-INSTALASI.md
```

Perkiraan waktu: 45–60 menit. Kerjakan di laptop dengan akun Google yang akan menjadi **pemilik aplikasi** (spreadsheet, folder Drive, dan email notifikasi memakai akun ini).

---

## A. Backend (Google Apps Script)

1. Buka <https://script.google.com/home/projects/create>. Ganti nama proyek menjadi **SuratKilat Backend**.
2. ⚙ **Setelan proyek** → centang **Tampilkan file manifes "appsscript.json" di editor**.
3. Tempel berkas dari folder `backend/` (nama harus persis sama):
   - `appsscript.json` → ganti seluruh isinya.
   - `Kode.gs` bawaan → **Ganti nama** menjadi `Config`, lalu tempel isi `Config.gs`.
   - Berkas lain: klik **+** → **Skrip** → beri nama (tanpa `.gs`) → tempel isi → **Ctrl+S**.
   - Urutan yang disarankan: Config, Core, Db, Auth, QrLib, Template, Render, Nomor, SuratKeluar, SuratMasuk, Distribusi, Agenda, Master, Verifikasi, Notifikasi, Migrasi, Sistem.
4. Buka `Sistem.gs`, pilih fungsi **setupAppEnvironment** → **▷ Jalankan** → **Tinjau izin** → pilih akun → **Lanjutan** → **Buka SuratKilat Backend (tidak aman)** → **Izinkan**.
   Tunggu log menulis **✅ Setup selesai.** Setup membuat:
   - folder Drive `📁 SuratKilat` (Master Template, Kop & Spesimen, Arsip Surat Keluar/[Tahun], Scan Surat Masuk/[Tahun], Arsip Rahasia, Bukti Ekspedisi, Backup, Draf Sementara);
   - spreadsheet database dengan 19 sheet + data awal (unit, klasifikasi arsip, jenis surat);
   - akun Anda sebagai **Superadmin pertama**;
   - 4 template surat contoh (Nota Dinas, Surat Undangan, Surat Keterangan, Surat Tugas);
   - trigger: `tugasHarian` (07.00 — pengingat disposisi + backup), `tugasRutin` (5 menit — antrean email), `keepWarm` (1 menit — cache hangat).
5. **Catat kata sandi darurat** dari log (bagian 🔐 AKSES DARURAT). Hanya tampil sekali. Lupa? Jalankan `resetAksesDarurat`.
6. **Deploy** → **Deployment baru** → ⚙ **Aplikasi web** → Jalankan sebagai **Saya** · Yang memiliki akses **Siapa saja** → **Deploy** → salin URL berakhiran `/exec`.
   > Akses harus "Siapa saja" karena frontend berada di domain lain (GitHub Pages). Data tetap aman: setiap permintaan diperiksa token login HMAC dan peran di server. Setelah login, akses dibatasi whitelist sheet `Pengguna`.
7. Uji: buka URL `/exec` di browser → harus tampil `{"success":true,"app":"SuratKilat",…}`.

Setelan setup aman diulang: rahasia tidak ditimpa, folder/sheet/template tidak digandakan.

## B. Frontend (GitHub Pages)

1. Ekstrak zip, buka folder `suratkilat/frontend`.
2. Edit `js/config.js` dengan Notepad — isi URL `/exec`:
   ```js
   window.APP_CONFIG = {
     GAS_URL: 'https://script.google.com/macros/s/AKfycb…/exec'
   };
   ```
3. Pasang Git (<https://git-scm.com/download/win>), lalu sekali saja:
   ```bash
   git config --global user.name "Nama Anda"
   git config --global user.email "email@akun-github.com"
   ```
4. Buat repository **Public** di <https://github.com/new> (mis. `suratkilat`), **jangan** centang README.
5. Di folder `frontend` buka PowerShell (ketik `powershell` di kolom alamat File Explorer), jalankan satu per satu:
   ```bash
   git init
   git add .
   git commit -m "SuratKilat v1.0.0"
   git branch -M main
   git remote add origin https://github.com/USERNAME/suratkilat.git
   git push -u origin main
   ```
   Bila diminta password, pakai **Personal Access Token** (<https://github.com/settings/tokens/new?scopes=repo>), bukan sandi akun. Saat ditempel, layar memang kosong — tekan Enter.
6. Di GitHub: **Settings → Pages** → Source **Deploy from a branch** → Branch **main** / **(root)** → **Save** → centang **Enforce HTTPS**. Tunggu 1–2 menit sampai muncul `https://USERNAME.github.io/suratkilat/`.
7. Pastikan repository berisi `index.html`, folder `css`, `js`, `icons` — tanpa berkas `.gs`. Jangan unggah lewat tombol "Upload files" di web GitHub (struktur folder rusak).

Update berikutnya cukup: `git add .` → `git commit -m "update"` → `git push`, lalu **Ctrl+Shift+R** di browser.

## C. Login Google (OAuth Client ID)

1. <https://console.cloud.google.com/projectcreate> → buat proyek **SuratKilat**.
2. **Google Auth Platform → Branding** → isi nama aplikasi & email → Audience **External** → Create → **Audience → Publish app**.
3. **Clients → Create client** → *Web application* → **Authorized JavaScript origins**: `https://USERNAME.github.io` (tanpa garis miring dan tanpa nama repo) → Create → salin **Client ID** (`….apps.googleusercontent.com`).

## D. Masuk pertama & setelan awal

1. Buka `https://USERNAME.github.io/suratkilat/#/darurat` → masuk dengan `darurat` + sandi dari log setup.
2. **Pengaturan → Login & Keamanan**: tempel Client ID → Simpan. Ganti sandi darurat (≥12 karakter, huruf + angka).
3. **Pengaturan → Identitas Instansi**: isi nama, singkatan, alamat, kontak, kota. `URL_FRONTEND` terisi otomatis saat superadmin pertama membuka aplikasi — pastikan benar karena dipakai di QR verifikasi & tautan email.
4. **Master Data**: sesuaikan Unit Kerja (kode dipakai di nomor), Klasifikasi Arsip (masa retensi), Jenis Surat.
5. **Master Data → Pengguna**: daftarkan semua akun Google (Superadmin / Approver / Pemohon).
   **Master Data → Pejabat**: tambah pejabat penanda tangan dengan **email yang sama** dengan akun Approver-nya, isi masa jabatan, unggah spesimen TTD (PNG transparan).
6. **Master Data → Template**: buka template contoh di Google Docs (sesuaikan kop/logo/tata letak) → **Pindai ulang**. Template baru: tempel URL Google Docs ber-placeholder `{{...}}` — aplikasi menyalinnya ke folder Master Template.
7. Uji alur: Pemohon membuat surat → Approver membuat PIN (Pengaturan → PIN Persetujuan) dan menyetujui → pindai QR di PDF.
8. Keluar dari akses darurat, lalu masuk dengan **Login Google**.

### Placeholder template

| Penanda | Diisi oleh |
|---|---|
| `{{NOMOR}}` `{{TANGGAL}}` `{{TAHUN}}` `{{BULAN_ROMAWI}}` `{{HARI}}` | sistem saat ditandatangani |
| `{{PERIHAL}}` `{{TUJUAN}}` `{{TEMBUSAN}}` `{{SIFAT}}` `{{JENIS_SURAT}}` `{{UNIT_NAMA}}` | form utama surat |
| `{{INSTITUSI_NAMA}}` `{{INSTITUSI_ALAMAT}}` `{{INSTITUSI_KONTAK}}` `{{INSTITUSI_KOTA}}` | Pengaturan → Identitas Instansi |
| `{{NAMA_PEJABAT}}` `{{JABATAN}}` `{{NIP}}` `{{TTD}}` | pejabat penanda tangan (snapshot saat ditandatangani) |
| `{{QR}}` `{{KODE_VERIFIKASI}}` `{{URL_VERIFIKASI}}` | sistem (bila `{{QR}}` tidak ada, QR ditambahkan di akhir surat) |
| `{{KOP}}` | gambar kop unit (Master Data → Kop Surat) |
| `{{ISI}}`, `{{ISI_…}}` | editor naskah (tebal, miring, daftar) |
| `{{TGL_…}}` / `{{TANGGAL_…}}` | isian tanggal → "20 November 2026" |
| `{{#PETUGAS}}` + `{{PETUGAS.NAMA}}` di baris tabel | tabel berulang |
| `{{?TEMBUSAN}}…{{/TEMBUSAN}}` | blok yang hilang bila kosong |
| lainnya (mis. `{{TEMPAT}}`) | kolom isian otomatis di form |

Pengubah: `|kapital` `|judul` `|kecil` `|rupiah` `|terbilang` `|tanggal:dd/MM/yyyy` `|bawaan:teks`.

## E. Pasang di HP (PWA)

Android (Chrome): menu ⋮ → **Instal aplikasi**. iPhone (Safari): **Bagikan** → **Tambahkan ke Layar Utama**.

## Keamanan (ringkas)

- Semua rahasia ada di **Script Properties**: `SESSION_SECRET`, `EMERGENCY_*`, `GOOGLE_CLIENT_ID`, `PIN_<pejabat>` (hash + salt), ID spreadsheet/folder. Tidak ada di kode, Sheets, frontend, maupun log.
- Token sesi HMAC 12 jam, dikirim di body POST. Menonaktifkan pengguna / mengubah peran langsung mengakhiri sesinya.
- PIN: 5× salah → terkunci 15 menit. Pembuat surat tidak dapat menyetujui suratnya sendiri; Superadmin tidak menyetujui surat.
- Klasifikasi Rahasia/Sangat Rahasia: PDF disimpan di folder **Arsip Rahasia**, diberi tanda klasifikasi, tidak dilampirkan di email, dan setiap akses tercatat di Audit Log.
- Halaman verifikasi publik hanya menampilkan nomor, tanggal, instansi, status, jenis pengesahan, dan hash.
- Jangan membagikan spreadsheet database dan jangan menambah editor proyek Apps Script sembarangan (editor dapat melihat Script Properties).
- Rotasi bila curiga bocor: jalankan `rotasiSecretSesi` (semua pengguna login ulang), ganti sandi darurat dari dashboard.

> Persetujuan Internal + QR termasuk tanda tangan elektronik **tidak tersertifikasi** (PP 71/2019) — sesuai untuk surat internal & surat keterangan. Jenis surat yang ditandai "Perlu TTE tersertifikasi" disiapkan untuk integrasi BSrE/PSrE di Fase 2.

## Kinerja

- Tampilan dibuka instan dari cache perangkat, lalu disegarkan di latar (stale-while-revalidate). Menu yang sering dibuka di-prefetch saat browser idle; beberapa permintaan baca digabung menjadi satu eksekusi (batch).
- Server: cache berversi per sheet (CacheService, dipecah bila >90 KB), baca Sheets sekali per eksekusi, tulis per baris (bukan seluruh sheet), kunci (LockService) hanya untuk penomoran & perubahan status.
- Email dikirim di luar jalur respons (antrean) dan digabung per penerima (digest).
- Perubahan langsung di Google Sheets dapat tampil sampai ±10 menit kemudian.
- Kuota trigger akun Gmail ±90 menit/hari; keepWarm memakai ±10–20 menit. Matikan dengan `matikanKeepWarm` bila perlu (`nyalakanKeepWarm` untuk menyalakan lagi). Cek kesehatan: `cekPerforma` atau menu **Pengaturan → Sistem & Kinerja**. Di console browser: `Perf.table()` / `Perf.summary()`.

## Migrasi data dari aplikasi lama

**Pengaturan → Migrasi Data**: tempel URL spreadsheet lama (hanya dibaca) → **Pindai (dry-run)** → periksa laporan → **Jalankan Import**. Kolom dicocokkan berdasarkan nama ("No Surat", "Tgl Surat", "Hal", "Kepada", "Sifat", "No Agenda", "Pengirim", "Role", …). Aman diulang (upsert per kunci alami). Nomor surat lama otomatis didaftarkan ke Registri agar tidak dipakai ulang.

Cutover: import → cek data → tepat sebelum pindah, jalankan import sekali lagi (delta) → umumkan alamat baru. Gunakan akun Google yang sama agar ID berkas PDF/scan lama tetap terbaca. Sesi lama tidak ikut pindah (pengguna cukup login ulang). Untuk upgrade skema di versi berikutnya jalankan `migrasiSkema` (hanya menambah sheet/kolom).

## Memperbarui backend

Tempel kode baru → Simpan → **Deploy → Kelola deployment → ✏️ → Versi: Versi baru → Deploy** (jangan "Deployment baru", agar URL `/exec` tetap).

## Kendala umum

| Gejala | Solusi |
|---|---|
| "Konfigurasi belum lengkap" | `js/config.js` masih berisi `GANTI_…` — isi URL `/exec`, push ulang. |
| "Server membalas tidak valid" | URL harus berakhiran `/exec`, deployment "Siapa saja", sudah Deploy versi terbaru. |
| Tombol Google tidak muncul / error origin | Client ID belum diisi, atau origin `https://USERNAME.github.io` belum ditambahkan. |
| "Email … belum terdaftar" | Tambahkan di Master Data → Pengguna. |
| "Pejabat … belum punya akun Approver aktif" | Email pejabat harus sama dengan akun berperan Approver yang aktif. |
| PIN terkunci | Tunggu 15 menit. |
| Status "Disetujui" tetapi PDF belum terbit | Buka detail surat → **Terbitkan ulang PDF** (biasanya kuota Docs/Drive sedang penuh). |
| QR menunjuk alamat `/exec?v=` | `URL_FRONTEND` kosong saat surat terbit; isi di Identitas Instansi. Halaman cadangan `/exec?v=` tetap berfungsi. |
| Email notifikasi terlambat | Antrean dikirim tiap 5 menit / setelah aksi; kuota MailApp harian terbatas. |
| "…is not defined" saat Jalankan | Ada berkas yang belum ditempel/disimpan atau namanya salah ketik. |
| Tampilan versi lama | Ctrl+Shift+R, atau tutup lalu buka aplikasi di HP. |

## Hasil pengujian sebelum diserahkan

- Simulator Google Apps Script di Node (Sheets/Drive/Docs/Cache/Properties/Lock tiruan, kunci tidak-reentrant): **136/136 lulus** — setup idempoten, login darurat & penguncian, login Google (aud/iss/exp), RBAC, PIN 5× terkunci, pemisahan tugas, nomor tanpa ganda & nomor batal tidak dipakai ulang, PDF + QR + hash, verifikasi Sah/Dibatalkan, hak akses 4 klasifikasi, surat masuk + disposisi + pengingat sekali kirim, ekspedisi email, migrasi dry-run/idempoten/delta, tidak ada rahasia di respons/Sheets/log.
- Browser (Playwright + Chromium, laptop 1440px & HP 390px): **29/29 lulus, 0 error JS** — login, dashboard, pindah menu < 300 ms dari cache, ekspor Excel/PDF, generator surat dengan pratinjau real-time, persetujuan PIN di HP, verifikasi publik + cek hash PDF.
- Catatan: pengujian memakai layanan tiruan; perilaku asli Google Docs (tata letak hasil cetak) perlu dicek sekali pada akun Anda dengan template contoh.
