/**
 * Config.gs — Konstanta aplikasi, skema database (sheet & kolom), peran, status, dan pengaturan bawaan.
 * Berkas ini hanya berisi nilai tetap. Rahasia TIDAK PERNAH ditulis di sini (lihat Script Properties).
 */
var APP_NAME = 'SuratKilat';
var APP_VERSION = '1.0.0';
var TZ = 'Asia/Jakarta';
var SESI_JAM = 12;                       // umur token sesi (jam)
var PIN_MAKS_GAGAL = 5;                  // PIN salah 5x → kunci sementara
var PIN_KUNCI_MENIT = 15;

/** Skema database. Urutan kolom = urutan di sheet. Kolom tambahan aman ditambah di akhir (migrasiSkema). */
var SKEMA = {
  // ---------- Master data
  Unit_Kerja: ['ID_Unit', 'Kode_Unit', 'Nama_Unit', 'ID_Kop_Surat', 'Status'],
  Pejabat: ['ID_Pejabat', 'Nama', 'Jabatan', 'NIP', 'ID_Unit', 'Email', 'Tanggal_Mulai', 'Tanggal_Selesai', 'ID_Spesimen_TTD', 'Hash_PIN', 'Salt', 'Status'],
  Klasifikasi_Arsip: ['Kode_Klasifikasi', 'Uraian', 'Masa_Retensi_Aktif_Tahun', 'Nasib_Akhir'],
  Jenis_Surat: ['ID_Jenis', 'Nama_Jenis', 'Kode_Jenis', 'Kode_Klasifikasi_Default', 'Perlu_TTE_Tersertifikasi', 'Status'],
  Kop_Surat: ['ID_Kop', 'Nama', 'ID_File_Kop'],
  Master_Template: ['ID_Template', 'ID_Jenis', 'Nama_Template', 'ID_Google_Doc', 'Daftar_Placeholder', 'Status_Aktif', 'Versi', 'Struktur_Pratinjau', 'Diperbarui'],
  // ---------- Penomoran
  Konfigurasi_Penomoran: ['ID', 'ID_Jenis', 'Kode_Unit', 'Nomor_Terakhir', 'Tahun', 'Format'],
  Registri_Nomor: ['Nomor_Surat', 'ID_Surat', 'Status', 'Waktu', 'Alasan_Batal'],
  // ---------- Transaksi
  Surat_Keluar: ['ID_Surat', 'Nomor_Surat', 'Tanggal', 'Perihal', 'Tujuan', 'Tembusan', 'ID_Jenis', 'ID_Template', 'ID_Unit',
    'Kode_Klasifikasi', 'Klasifikasi_Keamanan', 'Status', 'Jenis_TTE', 'Pemohon_Email', 'ID_Pejabat', 'Pejabat_Penandatangan',
    'Versi', 'Data_Isian', 'Akses_Khusus', 'ID_PDF_Drive', 'Hash_Dokumen', 'Kode_Verifikasi', 'Tanggal_Jatuh_Retensi',
    'Catatan_Revisi', 'Alasan_Batal', 'Diajukan_Pada', 'Disetujui_Pada', 'Dibuat_Pada', 'Diubah_Pada'],
  Versi_Surat: ['ID_Surat', 'Versi', 'ID_File', 'Diubah_Oleh', 'Waktu', 'Catatan_Revisi'],
  Surat_Masuk: ['ID_SuratMasuk', 'Nomor_Agenda', 'Tanggal_Terima', 'Tanggal_Surat', 'Asal_Instansi', 'Nomor_Surat_Asal', 'Perihal',
    'Kode_Klasifikasi', 'Klasifikasi_Keamanan', 'ID_Scan_Drive', 'Status', 'Diinput_Oleh', 'Tanggal_Jatuh_Retensi', 'Teks_OCR', 'Dibuat_Pada'],
  Disposisi: ['ID_Disposisi', 'ID_SuratMasuk', 'Dari', 'Kepada', 'Instruksi', 'Batas_Waktu', 'Status_Tindak_Lanjut', 'Catatan',
    'Waktu_Selesai', 'Pengingat', 'Dibuat_Pada'],
  Ekspedisi: ['ID', 'ID_Surat', 'Tanggal_Kirim', 'Cara_Kirim', 'Penerima', 'Bukti_Terima', 'Dicatat_Oleh'],
  // ---------- Sistem
  Pengguna: ['Email', 'Nama', 'Peran', 'ID_Unit', 'Status', 'Dibuat_Pada'],
  Log_Audit: ['Waktu', 'Email', 'Aksi', 'ID_Terkait', 'Detail'],
  Konfigurasi_Sistem: ['Kunci', 'Nilai', 'Keterangan'],
  Antrean_Notif: ['ID', 'Waktu', 'Kepada', 'Subjek', 'Isi', 'Status', 'Percobaan', 'Terkirim_Pada'],
  AppConfig: ['Kunci', 'Nilai', 'Keterangan']
};

/** Kunci baris per sheet (dipakai ubah_/cari_). */
var KUNCI = {
  Unit_Kerja: 'ID_Unit', Pejabat: 'ID_Pejabat', Klasifikasi_Arsip: 'Kode_Klasifikasi', Jenis_Surat: 'ID_Jenis',
  Kop_Surat: 'ID_Kop', Master_Template: 'ID_Template', Konfigurasi_Penomoran: 'ID', Registri_Nomor: 'Nomor_Surat',
  Surat_Keluar: 'ID_Surat', Surat_Masuk: 'ID_SuratMasuk', Disposisi: 'ID_Disposisi', Ekspedisi: 'ID',
  Pengguna: 'Email', Konfigurasi_Sistem: 'Kunci', Antrean_Notif: 'ID'
};

var PERAN = { SA: 'superadmin', AP: 'approver', PM: 'pemohon' };
var SEMUA_PERAN = ['superadmin', 'approver', 'pemohon'];
var LABEL_PERAN = { superadmin: 'Superadmin', approver: 'Approver (Pimpinan)', pemohon: 'Pemohon (Staf)' };

var KLASIFIKASI = ['Biasa', 'Terbatas', 'Rahasia', 'Sangat Rahasia'];
var STATUS_SK = ['Draf', 'Diajukan', 'Revisi', 'Disetujui', 'Ditandatangani', 'Dikirim', 'Diarsipkan', 'Dibatalkan'];
var STATUS_SM = ['Baru', 'Didisposisikan', 'Selesai Tindak Lanjut', 'Diarsipkan'];
var STATUS_TL = ['Belum', 'Sebagian', 'Selesai'];
var CARA_KIRIM = ['Email', 'Kurir', 'Pos', 'Diantar Langsung', 'Ekspedisi', 'Lainnya'];

/** Pengaturan biasa (Kelas C) — disimpan di sheet Konfigurasi_Sistem, bisa diubah dari menu Pengaturan. */
var PENGATURAN_BAWAAN = [
  ['INSTITUSI_NAMA', 'Nama Instansi Anda', 'Nama lengkap instansi penerbit surat'],
  ['INSTITUSI_SINGKAT', 'INSTANSI', 'Singkatan instansi'],
  ['INSTITUSI_ALAMAT', 'Alamat instansi', 'Alamat lengkap untuk kop surat'],
  ['INSTITUSI_KONTAK', 'Telp. (021) 000000 · surat@instansi.ac.id', 'Telepon / email / laman'],
  ['INSTITUSI_KOTA', 'Bogor', 'Kota penerbitan surat'],
  ['URL_FRONTEND', '', 'Alamat aplikasi (GitHub Pages). Terisi otomatis saat superadmin pertama kali membuka aplikasi'],
  ['NOMOR_SAAT', 'setujui', 'Kapan nomor surat dibuat: ajukan / setujui'],
  ['NOMOR_PAD', '3', 'Jumlah digit nomor urut (3 → 001)'],
  ['FORMAT_NOMOR_BAWAAN', '{no}/{kode_jenis}/{kode_unit}/{bulan_romawi}/{tahun}', 'Format nomor bila belum diatur per jenis/unit'],
  ['FORMAT_AGENDA_MASUK', '{no}/SM/{bulan_romawi}/{tahun}', 'Format nomor agenda surat masuk'],
  ['NOTIF_EMAIL_AKTIF', 'ya', 'Kirim notifikasi Gmail (ya/tidak)'],
  ['PENGINGAT_DISPOSISI_HARI', '1', 'Pengingat dikirim H-n sebelum batas waktu disposisi'],
  ['RETENSI_PERINGATAN_HARI', '90', 'Arsip dianggap "mendekati retensi" bila sisa hari ≤ nilai ini'],
  ['MAKS_UNGGAH_MB', '10', 'Ukuran maksimal unggahan scan/bukti (MB)'],
  ['BACKUP_SIMPAN_HARI', '14', 'Lama menyimpan berkas backup harian (hari)']
];
/** Pengaturan yang boleh dikirim ke semua pengguna yang sudah login. */
var PENGATURAN_PUBLIK = ['INSTITUSI_NAMA', 'INSTITUSI_SINGKAT', 'INSTITUSI_ALAMAT', 'INSTITUSI_KONTAK', 'INSTITUSI_KOTA',
  'URL_FRONTEND', 'NOMOR_SAAT', 'NOMOR_PAD', 'FORMAT_NOMOR_BAWAAN', 'MAKS_UNGGAH_MB', 'RETENSI_PERINGATAN_HARI', 'PENGINGAT_DISPOSISI_HARI'];

/** Data awal (seed) — hanya ditulis bila sheet masih kosong. */
var SEED = {
  Unit_Kerja: [
    ['u-rek', 'REK', 'Rektorat / Pimpinan', '', 'Aktif'],
    ['u-tu', 'TU', 'Bagian Tata Usaha', '', 'Aktif'],
    ['u-akd', 'AKD', 'Bagian Akademik', '', 'Aktif'],
    ['u-keu', 'KEU', 'Bagian Keuangan', '', 'Aktif']
  ],
  Klasifikasi_Arsip: [
    ['OT.01', 'Organisasi dan Tata Laksana', 5, 'Permanen'],
    ['KP.01', 'Kepegawaian — Pengadaan & Mutasi', 5, 'Musnah'],
    ['KU.01', 'Keuangan — Anggaran', 10, 'Musnah'],
    ['PP.01', 'Pendidikan & Pengajaran', 5, 'Musnah'],
    ['HM.01', 'Kehumasan & Undangan', 2, 'Musnah'],
    ['PR.01', 'Perencanaan & Program', 5, 'Permanen']
  ],
  Jenis_Surat: [
    ['j-nd', 'Nota Dinas', 'ND', 'OT.01', 'Tidak', 'Aktif'],
    ['j-und', 'Surat Undangan', 'UND', 'HM.01', 'Tidak', 'Aktif'],
    ['j-sk', 'Surat Keterangan', 'SKET', 'KP.01', 'Tidak', 'Aktif'],
    ['j-st', 'Surat Tugas', 'ST', 'KP.01', 'Tidak', 'Aktif'],
    ['j-kep', 'Surat Keputusan', 'SK', 'OT.01', 'Ya', 'Aktif']
  ]
};

/** Bulan & angka Romawi. */
var BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
var HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
var ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
