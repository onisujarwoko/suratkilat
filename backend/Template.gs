/**
 * Template.gs — Mesin template (gas-doc-engine): pindai placeholder {{...}} di Google Docs,
 * susun skema form otomatis, struktur pratinjau real-time, dan template contoh siap pakai.
 */
var DE_POLA = /\{\{\s*([#?\/]?)\s*([A-Za-z][A-Za-z0-9_.]*)\s*(?:\|\s*([^}]*?))?\s*\}\}/g;
var DE_SISTEM = ['NO', 'NOMOR', 'TANGGAL', 'TAHUN', 'BULAN', 'BULAN_ROMAWI', 'HARI', 'JENIS_SURAT', 'UNIT_NAMA', 'UNIT_KODE', 'SIFAT', 'TEMBUSAN', 'PERIHAL', 'TUJUAN'];
var DE_INSTITUSI = /^(INSTITUSI_[A-Z_]+|LOGO|KOP)$/;
var DE_VERIF = ['QR', 'KODE_VERIFIKASI', 'URL_VERIFIKASI'];
var DE_SLOT = /^(NAMA_PEJABAT|JABATAN|NIP|TTD|PANGKAT)(?:_(\d+))?$/;
var DE_BAKU = { ISI: 'Isi Surat', LAMPIRAN: 'Lampiran', TENTANG: 'Tentang', MENIMBANG: 'Menimbang', MENGINGAT: 'Mengingat', MEMUTUSKAN: 'Memutuskan', MENETAPKAN: 'Menetapkan' };

function dePindaiTeks(teks) {
  var hasil = [], m, re = new RegExp(DE_POLA.source, 'g');
  while ((m = re.exec(String(teks || '')))) hasil.push({ jenis: m[1] || '', kunci: m[2].toUpperCase(), pengubah: (m[3] || '').trim(), mentah: m[0] });
  return hasil;
}
function deKategori(k) {
  if (DE_SISTEM.indexOf(k) >= 0) return 'sistem';
  if (DE_INSTITUSI.test(k)) return 'institusi';
  if (DE_VERIF.indexOf(k) >= 0) return 'verifikasi';
  if (DE_SLOT.test(k)) return 'pejabat';
  if (DE_BAKU[k]) return 'baku';
  return 'kustom';
}
function deTebakTipe(k) {
  if (/^(ISI|MENIMBANG|MENGINGAT|MEMUTUSKAN|MENETAPKAN)$/.test(k) || /_NASKAH$/.test(k) || /^ISI_/.test(k)) return 'naskah';
  if (/^(TGL|TANGGAL)_/.test(k)) return 'tanggal';
  if (/^(FOTO|GAMBAR)_/.test(k)) return 'gambar';
  if (/(JUMLAH|NOMINAL|TOTAL|BIAYA|HARGA)/.test(k)) return 'angka';
  if (/(ALAMAT|KETERANGAN|CATATAN)/.test(k)) return 'area';
  return 'teks';
}
function deLabel(k) {
  if (DE_BAKU[k]) return DE_BAKU[k];
  return k.replace(/^(TGL|TANGGAL)_/, 'Tanggal ').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, function (h) { return h.toUpperCase(); });
}

/** Penanda → { bidang, slot, hilang, sistem }. Setelan admin lama (label/tipe/wajib/opsi/urutan) dipertahankan. */
function deSusunSkema(penanda, lama) {
  lama = lama || { bidang: [], slot: [] };
  var petaLama = {}; (lama.bidang || []).forEach(function (b) { petaLama[b.kunci] = b; });
  var bidang = [], slotPeta = {}, lihat = {}, sistem = {};
  penanda.forEach(function (p) {
    if (p.jenis === '/') return;
    if (p.jenis === '#') {
      if (!lihat[p.kunci]) { lihat[p.kunci] = true; bidang.push(petaLama[p.kunci] || { kunci: p.kunci, label: deLabel(p.kunci), tipe: 'daftar', kolom: [], wajib: false }); }
      return;
    }
    var titik = p.kunci.indexOf('.');
    if (titik > 0) {
      var induk = p.kunci.slice(0, titik), sub = p.kunci.slice(titik + 1);
      var bk = bidang.filter(function (b) { return b.kunci === induk; })[0];
      if (!bk) { bk = petaLama[induk] || { kunci: induk, label: deLabel(induk), tipe: 'daftar', kolom: [], wajib: false }; bidang.push(bk); lihat[induk] = true; }
      bk.kolom = bk.kolom || [];
      if (!bk.kolom.some(function (k) { return k.kunci === sub; })) bk.kolom.push({ kunci: sub, label: deLabel(sub), tipe: deTebakTipe(sub) });
      return;
    }
    var kat = deKategori(p.kunci);
    if (kat === 'pejabat') { var s = DE_SLOT.exec(p.kunci), no = Number(s[2] || 1); slotPeta[no] = slotPeta[no] || []; if (slotPeta[no].indexOf(s[1]) < 0) slotPeta[no].push(s[1]); return; }
    if (kat !== 'baku' && kat !== 'kustom') { sistem[p.kunci] = true; return; }
    if (lihat[p.kunci]) return;
    lihat[p.kunci] = true;
    bidang.push(petaLama[p.kunci] || { kunci: p.kunci, label: deLabel(p.kunci), tipe: deTebakTipe(p.kunci), wajib: p.jenis !== '?' && !/bawaan/i.test(p.pengubah) && p.kunci !== 'LAMPIRAN', bantu: '', opsi: [], kategori: kat });
  });
  var urutLama = (lama.bidang || []).map(function (b) { return b.kunci; });
  bidang.sort(function (a, b) { var ia = urutLama.indexOf(a.kunci), ib = urutLama.indexOf(b.kunci); return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib); });
  var hilang = urutLama.filter(function (k) { return !lihat[k]; });
  var slot = Object.keys(slotPeta).map(Number).sort().map(function (no) { return { slot: no, penanda: slotPeta[no] }; });
  return { bidang: bidang, slot: slot, hilang: hilang, sistem: Object.keys(sistem) };
}

/** Teks mentah + struktur pratinjau dari Google Docs. */
function deBacaDocs_(fileId) {
  var f = DriveApp.getFileById(fileId);
  if (f.getMimeType() !== MimeType.GOOGLE_DOCS) tolak_('Template harus Google Docs. Buka berkas Word/PDF-nya lalu File → Simpan sebagai Google Dokumen.');
  var d = DocumentApp.openById(fileId), teks = [], struktur = [];
  var hd = d.getHeader(), ft = d.getFooter();
  if (hd) { teks.push(hd.getText()); deStruktur_(hd, struktur, 'hdr'); }
  teks.push(d.getBody().getText()); deStruktur_(d.getBody(), struktur, '');
  if (ft) { teks.push(ft.getText()); deStruktur_(ft, struktur, 'ftr'); }
  return { teks: teks.join('\n'), struktur: struktur, nama: f.getName() };
}
function deRata_(a) {
  var H = DocumentApp.HorizontalAlignment;
  if (a === H.CENTER) return 'c'; if (a === H.RIGHT) return 'r'; if (a === H.JUSTIFY) return 'j'; return 'l';
}
function deStruktur_(wadah, out, zona) {
  var T = DocumentApp.ElementType, n = wadah.getNumChildren();
  for (var i = 0; i < n && out.length < 400; i++) {
    var el = wadah.getChild(i), tp = el.getType();
    if (tp === T.PARAGRAPH || tp === T.LIST_ITEM) {
      var p = tp === T.PARAGRAPH ? el.asParagraph() : el.asListItem(), t = p.getText(), tx = p.editAsText(), gambar = false;
      for (var c = 0; c < p.getNumChildren(); c++) if (p.getChild(c).getType() === T.INLINE_IMAGE) gambar = true;
      var b = false, z = null, u = false;
      if (t) { b = !!tx.isBold(0); z = tx.getFontSize(0); u = !!tx.isUnderline(0); }
      var hr = false; for (var c2 = 0; c2 < p.getNumChildren(); c2++) if (p.getChild(c2).getType() === T.HORIZONTAL_RULE) hr = true;
      out.push({ k: tp === T.LIST_ITEM ? 'li' : 'p', t: t, a: deRata_(p.getAlignment()), b: b, u: u, z: z, img: gambar, hr: hr, zona: zona,
        h: p.getHeading && String(p.getHeading()) !== 'NORMAL' ? 1 : 0 });
    } else if (tp === T.TABLE) {
      var tb = el.asTable(), baris = [];
      for (var r = 0; r < tb.getNumRows() && r < 60; r++) {
        var row = tb.getRow(r), sel = [];
        for (var k = 0; k < row.getNumCells(); k++) sel.push(row.getCell(k).getText());
        baris.push(sel);
      }
      out.push({ k: 'tbl', r: baris, bw: tb.getBorderWidth ? Number(tb.getBorderWidth() || 0) : 1, zona: zona });
    } else if (tp === T.HORIZONTAL_RULE) out.push({ k: 'hr', zona: zona });
  }
}

function folderTemplate_() { return DriveApp.getFolderById(prop_('FOLDER_TEMPLATE')); }
function dalamFolder_(file, folderId) { var it = file.getParents(); while (it.hasNext()) if (it.next().getId() === folderId) return true; return false; }

/** Ambil skema + struktur template (untuk form & pratinjau). */
function apiTemplateGet_(ctx, d) {
  var t = cari_('Master_Template', d.id);
  if (!t) return fail_('Template tidak ditemukan.');
  return ok_({
    id: t.ID_Template, nama: t.Nama_Template, idJenis: t.ID_Jenis, aktif: t.Status_Aktif !== 'Nonaktif', versi: t.Versi,
    skema: jsonAman_(t.Daftar_Placeholder, { bidang: [], slot: [] }), struktur: jsonAman_(t.Struktur_Pratinjau, []),
    urlDoc: ctx.role === 'superadmin' ? 'https://docs.google.com/document/d/' + t.ID_Google_Doc + '/edit' : ''
  });
}

/** Simpan template: baru (dari URL Google Docs) atau ubah nama/jenis/status/setelan kolom. */
function apiTemplateSimpan_(ctx, d) {
  var id = str_(d.id), lama = id ? cari_('Master_Template', id) : null;
  if (id && !lama) return fail_('Template tidak ditemukan.');
  var nama = bersih_(d.nama, 150), idJenis = str_(d.idJenis);
  if (!nama) return fail_('Nama template wajib diisi.');
  if (!jenisById_(idJenis)) return fail_('Pilih jenis surat yang valid.');
  var patch = { Nama_Template: nama, ID_Jenis: idJenis, Status_Aktif: d.aktif === false ? 'Nonaktif' : 'Aktif', Diperbarui: sekarang_() };
  if (d.url) {
    var fid = (String(d.url).match(/[-\w]{25,}/) || [])[0];
    if (!fid) return fail_('URL Google Docs tidak valid.');
    var f;
    try { f = DriveApp.getFileById(fid); } catch (e) { return fail_('Berkas tidak bisa dibuka. Pastikan dokumen dapat diakses akun pemilik aplikasi.'); }
    if (!dalamFolder_(f, prop_('FOLDER_TEMPLATE'))) f = f.makeCopy('[Template] ' + nama, folderTemplate_());
    patch.ID_Google_Doc = f.getId();
  }
  if (d.bidang && lama) {
    var sk = jsonAman_(lama.Daftar_Placeholder, { bidang: [], slot: [] }), peta = {};
    sk.bidang.forEach(function (b) { peta[b.kunci] = b; });
    sk.bidang = (d.bidang || []).filter(function (b) { return peta[b.kunci]; }).map(function (b) {
      var x = peta[b.kunci];
      x.label = bersih_(b.label, 80) || x.label; x.wajib = !!b.wajib; x.bantu = bersih_(b.bantu, 200);
      if (['teks', 'area', 'naskah', 'tanggal', 'angka', 'pilihan', 'daftar', 'gambar'].indexOf(b.tipe) >= 0) x.tipe = b.tipe;
      x.opsi = (b.opsi || []).map(function (o) { return bersih_(o, 100); }).filter(String).slice(0, 50);
      return x;
    });
    patch.Daftar_Placeholder = JSON.stringify(sk);
  }
  var hasil;
  if (lama) hasil = ubah_('Master_Template', id, patch);
  else {
    if (!patch.ID_Google_Doc) return fail_('Tempel URL Google Docs template.');
    patch.ID_Template = uuid_('tpl'); patch.Versi = 0; patch.Daftar_Placeholder = '{"bidang":[],"slot":[]}'; patch.Struktur_Pratinjau = '[]';
    hasil = tambah_('Master_Template', patch);
  }
  var idT = lama ? id : patch.ID_Template;
  if (d.url || !lama) { var pd = pindaiTemplate_(idT); if (!pd.success) return pd; }
  audit_(ctx, lama ? 'TEMPLATE_DIUBAH' : 'TEMPLATE_DIBUAT', idT, nama);
  return apiTemplateGet_(ctx, { id: idT });
}

function pindaiTemplate_(id) {
  var t = cari_('Master_Template', id);
  if (!t) return fail_('Template tidak ditemukan.');
  var baca = deBacaDocs_(t.ID_Google_Doc), penanda = dePindaiTeks(baca.teks);
  if (!penanda.length) return fail_('Tidak ada placeholder {{...}} di template ini. Tambahkan misalnya {{PERIHAL}} atau {{ISI}}.');
  var skema = deSusunSkema(penanda, jsonAman_(t.Daftar_Placeholder, null));
  var struktur = JSON.stringify(baca.struktur);
  if (struktur.length > 48000) struktur = JSON.stringify(baca.struktur.slice(0, 120));
  ubah_('Master_Template', id, { Daftar_Placeholder: JSON.stringify(skema), Struktur_Pratinjau: struktur, Versi: Number(t.Versi || 0) + 1, Diperbarui: sekarang_() });
  return ok_({ jumlah: penanda.length, hilang: skema.hilang });
}
function apiTemplatePindai_(ctx, d) {
  var r = pindaiTemplate_(str_(d.id)); if (!r.success) return r;
  audit_(ctx, 'TEMPLATE_DIPINDAI', d.id, r.data.jumlah + ' penanda');
  var g = apiTemplateGet_(ctx, { id: d.id }); g.message = 'Pindai selesai: ' + r.data.jumlah + ' penanda.' + (r.data.hilang.length ? ' Kolom tidak lagi ada di template: ' + r.data.hilang.join(', ') : '');
  return g;
}

// ============================================================ Template contoh (dibuat otomatis saat setup)
function apiTemplateContoh_(ctx) { var n = buatTemplateContoh_(); audit_(ctx, 'TEMPLATE_CONTOH', '-', n + ' template'); return ok_({ dibuat: n }, n ? n + ' template contoh dibuat.' : 'Template contoh sudah ada.'); }

function buatTemplateContoh_() {
  var ada = {}; objs_('Master_Template').forEach(function (t) { ada[t.ID_Jenis] = true; });
  var daftar = [
    { jenis: 'j-nd', nama: 'Nota Dinas (Contoh)', judul: 'NOTA DINAS', meta: [['Yth.', '{{TUJUAN}}'], ['Dari', '{{JABATAN}}'], ['Hal', '{{PERIHAL}}'], ['Sifat', '{{SIFAT}}'], ['Lampiran', '{{LAMPIRAN|bawaan:-}}']], isi: ['{{ISI}}'] },
    { jenis: 'j-und', nama: 'Surat Undangan (Contoh)', judul: '', meta: [['Nomor', '{{NOMOR}}'], ['Sifat', '{{SIFAT}}'], ['Lampiran', '{{LAMPIRAN|bawaan:-}}'], ['Hal', '{{PERIHAL}}']],
      tujuan: true, isi: ['{{ISI_PEMBUKA}}', '__ACARA__', '{{ISI_PENUTUP}}'] },
    { jenis: 'j-sk', nama: 'Surat Keterangan (Contoh)', judul: 'SURAT KETERANGAN', isi: ['Yang bertanda tangan di bawah ini menerangkan bahwa:', '__KET__', '{{KETERANGAN}}', 'Demikian surat keterangan ini dibuat untuk dipergunakan sebagaimana mestinya.'] },
    { jenis: 'j-st', nama: 'Surat Tugas (Contoh)', judul: 'SURAT TUGAS', isi: ['{{DASAR_PENUGASAN}}', 'Dengan ini menugaskan kepada:', '__PETUGAS__', 'Untuk {{URAIAN_TUGAS}} pada {{TGL_PELAKSANAAN}} bertempat di {{TEMPAT}}.', 'Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.'] }
  ];
  var dibuat = 0, folder = folderTemplate_();
  daftar.forEach(function (c) {
    if (ada[c.jenis]) return;
    var doc = DocumentApp.create('[Template] ' + c.nama), body = doc.getBody();
    body.setMarginTop(42).setMarginBottom(42).setMarginLeft(64).setMarginRight(56);
    var st = {}; st[DocumentApp.Attribute.FONT_FAMILY] = 'Times New Roman'; st[DocumentApp.Attribute.FONT_SIZE] = 12; body.setAttributes(st);
    var k1 = body.getChild(0).asParagraph(); k1.setText('{{INSTITUSI_NAMA|kapital}}'); k1.setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(true).setFontSize(14);
    body.appendParagraph('{{UNIT_NAMA}}').setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(true).setFontSize(12);
    body.appendParagraph('{{INSTITUSI_ALAMAT}} · {{INSTITUSI_KONTAK}}').setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(false).setFontSize(9);
    body.appendHorizontalRule();
    if (c.judul) {
      body.appendParagraph(c.judul).setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(true).setUnderline(true).setFontSize(13);
      body.appendParagraph('Nomor: {{NOMOR}}').setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(false).setUnderline(false).setFontSize(12);
    } else {
      body.appendParagraph('{{INSTITUSI_KOTA}}, {{TANGGAL}}').setAlignment(DocumentApp.HorizontalAlignment.RIGHT).editAsText().setBold(false).setFontSize(12);
    }
    if (c.meta) {
      var tm = body.appendTable(c.meta.map(function (m) { return [m[0], ':', m[1]]; }));
      tm.setBorderWidth(0); tm.setColumnWidth(0, 80); tm.setColumnWidth(1, 14);
    }
    if (c.tujuan) {
      body.appendParagraph('Yth. {{TUJUAN}}').editAsText().setBold(false);
      body.appendParagraph('di tempat');
    }
    body.appendParagraph('');
    c.isi.forEach(function (baris) {
      if (baris === '__ACARA__') {
        var ta = body.appendTable([['Hari, tanggal', ':', '{{TGL_ACARA|tanggal}}'], ['Waktu', ':', '{{WAKTU}}'], ['Tempat', ':', '{{TEMPAT}}'], ['Acara', ':', '{{ACARA}}']]);
        ta.setBorderWidth(0); ta.setColumnWidth(0, 110); ta.setColumnWidth(1, 14); return;
      }
      if (baris === '__KET__') {
        var tk = body.appendTable([['Nama', ':', '{{NAMA}}'], ['NIM/NIP', ':', '{{NIM_NIP}}'], ['Program/Unit', ':', '{{PROGRAM_UNIT}}']]);
        tk.setBorderWidth(0); tk.setColumnWidth(0, 110); tk.setColumnWidth(1, 14); return;
      }
      if (baris === '__PETUGAS__') {
        var tp = body.appendTable([['No', 'Nama', 'Jabatan'], ['{{#PETUGAS}}{{NO}}', '{{PETUGAS.NAMA}}', '{{PETUGAS.JABATAN}}']]);
        tp.setBorderWidth(1); tp.getRow(0).editAsText().setBold(true); return;
      }
      body.appendParagraph(baris).setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY).editAsText().setBold(false);
    });
    body.appendParagraph('');
    var ttd = body.appendTable([['{{QR}}', '{{INSTITUSI_KOTA}}, {{TANGGAL}}']]);
    ttd.setBorderWidth(0); ttd.setColumnWidth(0, 230);
    var selTtd = ttd.getCell(0, 1);                                   // satu penanda per paragraf → gambar TTD tepat di tempatnya
    ['{{JABATAN}},', '{{TTD}}', '{{NAMA_PEJABAT}}', 'NIP. {{NIP|bawaan:-}}'].forEach(function (t) { selTtd.appendParagraph(t); });
    body.appendParagraph('');
    body.appendParagraph('{{?TEMBUSAN}}Tembusan:').editAsText().setBold(false).setFontSize(10);
    body.appendParagraph('{{TEMBUSAN}}{{/TEMBUSAN}}').editAsText().setFontSize(10);
    doc.saveAndClose();
    var file = DriveApp.getFileById(doc.getId()); file.moveTo(folder);
    var id = uuid_('tpl');
    tambah_('Master_Template', { ID_Template: id, ID_Jenis: c.jenis, Nama_Template: c.nama, ID_Google_Doc: doc.getId(), Daftar_Placeholder: '{"bidang":[],"slot":[]}', Status_Aktif: 'Aktif', Versi: 0, Struktur_Pratinjau: '[]', Diperbarui: sekarang_() });
    pindaiTemplate_(id);
    dibuat++;
  });
  return dibuat;
}
