/**
 * Render.gs — Mengisi salinan template Google Docs: teks bergaya ikut penanda, naskah kaya (HTML),
 * baris tabel berulang, blok bersyarat, gambar (spesimen TTD, QR), tanda klasifikasi, lalu ekspor PDF.
 * Master template tidak pernah disentuh — selalu makeCopy dulu.
 */
function deTanggalId(v) {
  var d = keTanggal_(v);
  if (!d) return str_(v);
  return d.getDate() + ' ' + BULAN_ID[d.getMonth()] + ' ' + d.getFullYear();
}
function deRibuan(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function deTerbilang(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  var s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  function t(x) {
    if (x < 12) return s[x];
    if (x < 20) return t(x - 10) + ' belas';
    if (x < 100) return t(Math.floor(x / 10)) + ' puluh ' + t(x % 10);
    if (x < 200) return 'seratus ' + t(x - 100);
    if (x < 1000) return t(Math.floor(x / 100)) + ' ratus ' + t(x % 100);
    if (x < 2000) return 'seribu ' + t(x - 1000);
    if (x < 1e6) return t(Math.floor(x / 1000)) + ' ribu ' + t(x % 1000);
    if (x < 1e9) return t(Math.floor(x / 1e6)) + ' juta ' + t(x % 1e6);
    if (x < 1e12) return t(Math.floor(x / 1e9)) + ' miliar ' + t(x % 1e9);
    return t(Math.floor(x / 1e12)) + ' triliun ' + t(x % 1e12);
  }
  return n === 0 ? 'nol' : t(n).replace(/\s+/g, ' ').trim();
}
function dePengubah(nilai, pengubah) {
  var v = nilai === undefined || nilai === null ? '' : nilai;
  if (Array.isArray(v)) v = v.join(', ');
  var adaTgl = false;
  String(pengubah || '').split('|').forEach(function (p) {
    p = p.trim(); if (!p) return;
    var nama = p.split(':')[0].toLowerCase(), arg = p.slice(nama.length + 1);
    if (nama === 'bawaan' && String(v) === '') v = arg;
    else if (nama === 'kapital') v = String(v).toUpperCase();
    else if (nama === 'kecil') v = String(v).toLowerCase();
    else if (nama === 'judul') v = String(v).toLowerCase().replace(/\b\w/g, function (h) { return h.toUpperCase(); });
    else if (nama === 'rupiah') v = 'Rp' + deRibuan(v);
    else if (nama === 'ribuan') v = deRibuan(v);
    else if (nama === 'terbilang') v = deTerbilang(v) + (arg === 'rupiah' ? ' rupiah' : '');
    else if (nama === 'tanggal') { adaTgl = true; var dt = keTanggal_(v); v = !dt ? v : arg ? Utilities.formatDate(dt, TZ, arg) : deTanggalId(dt); }
  });
  if (!adaTgl && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) v = deTanggalId(v);   // tanggal ISO → "20 November 2026"
  return String(v);
}

// ============================================================ Renderer Google Docs
function deReDocs_(kunci) { return '(?i)\\{\\{\\s*[#?/]?\\s*' + kunci.replace(/\./g, '\\.') + '\\s*(\\|[^}]*)?\\}\\}'; }
function deWilayahDocs_(doc) { return [doc.getBody(), doc.getHeader(), doc.getFooter()].filter(function (x) { return x; }); }
function deGaya_(teksEl, offset) { var a = teksEl.getAttributes(offset), o = {}; Object.keys(a).forEach(function (k) { if (a[k] !== null && a[k] !== undefined) o[k] = a[k]; }); return o; }
function deParagrafInduk_(el) {
  var T = DocumentApp.ElementType;
  while (el && el.getType() !== T.PARAGRAPH && el.getType() !== T.LIST_ITEM) el = el.getParent();
  return el;
}

function deGantiDocs_(wilayah, data) {
  var POLA = '\\{\\{[^}]+\\}\\}', r, guard = 0;
  while ((r = wilayah.findText(POLA)) && guard++ < 3000) {
    var el = r.getElement().asText(), a = r.getStartOffset(), b = r.getEndOffsetInclusive();
    var p = dePindaiTeks(el.getText().slice(a, b + 1))[0];
    var nilai = (!p || p.jenis) ? '' : dePengubah(data[p.kunci], p.pengubah);
    var gaya = deGaya_(el, a);
    el.deleteText(a, b);
    if (nilai) { el.insertText(a, nilai); el.setAttributes(a, a + nilai.length - 1, gaya); }
  }
}

/** HTML editor → blok paragraf/daftar dengan run tebal/miring/garis bawah. */
function deUraiHtml(html) {
  var blok = [], cur = null, gaya = { b: 0, i: 0, u: 0 }, tumpuk = [], daftar = null;
  var bersih = String(html || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  var token = bersih.match(/<[^>]+>|[^<]+/g) || [];
  function baru(tipe) { cur = { tipe: tipe, runs: [] }; blok.push(cur); }
  function teks(t) {
    t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (!t.replace(/\s/g, '') && !cur) return;
    if (!cur) baru(daftar || 'p');
    cur.runs.push({ t: t.replace(/\s+/g, ' '), b: gaya.b > 0, i: gaya.i > 0, u: gaya.u > 0 });
  }
  token.forEach(function (tk) {
    if (tk.charAt(0) !== '<') { teks(tk); return; }
    var tutup = tk.charAt(1) === '/', nama = ((tk.match(/^<\/?\s*([a-z0-9]+)/i) || [])[1] || '').toLowerCase();
    var efek = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u' }[nama];
    if (efek) {
      if (!tutup) { var netral = /font-weight\s*:\s*(normal|400)/i.test(tk) || /docs-internal-guid/i.test(tk); var k = netral && efek === 'b' ? null : efek; tumpuk.push(k); if (k) gaya[k]++; }
      else { var kk = tumpuk.pop(); if (kk) gaya[kk]--; }
      return;
    }
    if (nama === 'ul' || nama === 'ol') { daftar = tutup ? null : nama; cur = null; return; }
    if (nama === 'li') { if (!tutup) baru(daftar || 'ul'); else cur = null; return; }
    if (nama === 'p' || nama === 'div' || /^h[1-6]$/.test(nama)) { if (!tutup) baru('p'); else cur = null; return; }
    if (nama === 'br') cur = null;
  });
  return blok.filter(function (b) { return b.runs.some(function (r) { return r.t.trim(); }); }).map(function (b) {
    b.runs[0].t = b.runs[0].t.replace(/^\s+/, ''); var z = b.runs[b.runs.length - 1]; z.t = z.t.replace(/\s+$/, ''); return b;
  });
}
function deTeksPolos_(html) { return deUraiHtml(html).map(function (b) { return b.runs.map(function (r) { return r.t; }).join(''); }).join('\n'); }

function deSisipNaskahDocs_(body, kunci, html) {
  var r = body.findText(deReDocs_(kunci));
  if (!r) return;
  var gaya = deGaya_(r.getElement().asText(), r.getStartOffset());
  var par = deParagrafInduk_(r.getElement());
  var wadah = par.getParent(), idx = wadah.getChildIndex(par), n = 0, itemPertama = {};
  var B = DocumentApp.Attribute.BOLD, I = DocumentApp.Attribute.ITALIC, U = DocumentApp.Attribute.UNDERLINE;
  deUraiHtml(html).forEach(function (bk) {
    var el = bk.tipe === 'p' ? wadah.insertParagraph(idx + 1 + n, '') : wadah.insertListItem(idx + 1 + n, '');
    n++;
    bk.runs.forEach(function (run) {
      if (!run.t) return;
      var t = el.appendText(run.t);
      t.setAttributes(gaya);
      t.setBold(!!gaya[B] || run.b); t.setItalic(!!gaya[I] || run.i); t.setUnderline(!!gaya[U] || run.u);
    });
    el.setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY);
    if (bk.tipe === 'p') el.setIndentFirstLine(0).setIndentStart(par.getIndentStart() || 0);
    else {
      el.setGlyphType(bk.tipe === 'ol' ? DocumentApp.GlyphType.NUMBER : DocumentApp.GlyphType.BULLET);
      if (itemPertama[bk.tipe]) el.setListId(itemPertama[bk.tipe]); else itemPertama[bk.tipe] = el;
    }
  });
  if (n) wadah.removeChild(par);
  else r.getElement().asText().deleteText(r.getStartOffset(), r.getEndOffsetInclusive());
}

function deSisipGambarDocs_(wilayah, kunci, blob, lebarPt) {
  var r, guard = 0;
  while ((r = wilayah.findText(deReDocs_(kunci))) && guard++ < 20) {
    var el = r.getElement().asText(), a = r.getStartOffset();
    el.deleteText(a, r.getEndOffsetInclusive());
    var par = deParagrafInduk_(el), posisi = 0;
    try { posisi = par.getChildIndex(el) + (a > 0 ? 1 : 0); } catch (e) { posisi = 0; }
    var img = par.insertInlineImage(posisi, blob.copyBlob ? blob.copyBlob() : blob);
    var w = lebarPt || 72, rasio = img.getHeight() / Math.max(1, img.getWidth());
    img.setWidth(w).setHeight(Math.round(w * rasio));
  }
}

function deBarisBerulangDocs_(body, kunci, daftar, dataUmum) {
  var r = body.findText(deReDocs_(kunci));
  if (!r) return;
  var row = r.getElement();
  while (row && row.getType() !== DocumentApp.ElementType.TABLE_ROW) row = row.getParent();
  if (!row) return;
  var tabel = row.getParent(), idx = tabel.getChildIndex(row);
  (daftar || []).forEach(function (item, i) {
    var salin = tabel.insertTableRow(idx + 1 + i, row.copy());
    var data = {}; Object.keys(dataUmum).forEach(function (k) { data[k] = dataUmum[k]; });
    Object.keys(item || {}).forEach(function (k) { data[kunci + '.' + k.toUpperCase()] = item[k]; });
    data.NO = String(i + 1); data[kunci] = '';
    deGantiDocs_(salin, data);
  });
  tabel.removeRow(idx);
}

/** Blok bersyarat {{?X}} … {{/X}}: dihapus bila X kosong, penandanya saja yang dihapus bila terisi. */
function deSyaratDocs_(body, data) {
  var guard = 0, r;
  while ((r = body.findText('\\{\\{\\s*\\?\\s*[A-Za-z][A-Za-z0-9_.]*\\s*\\}\\}')) && guard++ < 30) {
    var el = r.getElement().asText(), mentah = el.getText().slice(r.getStartOffset(), r.getEndOffsetInclusive() + 1);
    var kunci = dePindaiTeks(mentah)[0].kunci, nilai = data[kunci];
    var kosong = nilai === undefined || nilai === null || String(nilai).trim() === '' || (Array.isArray(nilai) && !nilai.length);
    var parBuka = deParagrafInduk_(el);
    var rt = body.findText('\\{\\{\\s*/\\s*' + kunci + '\\s*\\}\\}');
    var parTutup = rt ? deParagrafInduk_(rt.getElement()) : parBuka;
    if (kosong) {
      var wadah = parBuka.getParent(), i0 = -1, i1 = -1;
      try { i0 = wadah.getChildIndex(parBuka); i1 = wadah.getChildIndex(parTutup); } catch (e) { i1 = -1; }   // beda wadah → hanya hapus penanda
      if (i0 >= 0 && i1 >= i0) {
        for (var i = i1; i >= i0; i--) { if (wadah.getNumChildren() > 1) wadah.removeChild(wadah.getChild(i)); else wadah.getChild(i).asParagraph().setText(''); }
        continue;
      }
    }
    el.deleteText(r.getStartOffset(), r.getEndOffsetInclusive());
    if (rt) { var r2 = body.findText('\\{\\{\\s*/\\s*' + kunci + '\\s*\\}\\}'); if (r2) r2.getElement().asText().deleteText(r2.getStartOffset(), r2.getEndOffsetInclusive()); }
  }
}

function deTandaKlasifikasi_(body, klas, draf) {
  var teks = draf ? 'DRAF PRATINJAU — BELUM BERNOMOR DAN BELUM DISAHKAN' : '';
  if (klas === 'Rahasia' || klas === 'Sangat Rahasia') teks = klas.toUpperCase() + (teks ? ' · ' + teks : '');
  if (!teks) return;
  var p = body.insertParagraph(0, teks);
  p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  p.editAsText().setBold(true).setFontSize(9).setForegroundColor(draf && klas !== 'Rahasia' && klas !== 'Sangat Rahasia' ? '#6B7280' : '#B91C1C');
  if (!draf) { var q = body.appendParagraph(klas.toUpperCase()); q.setAlignment(DocumentApp.HorizontalAlignment.CENTER); q.editAsText().setBold(true).setFontSize(9).setForegroundColor('#B91C1C'); }
}

/** Render penuh satu dokumen dari template. Mengembalikan File salinan Google Docs. */
function deRenderDocs(templateDocId, folder, namaBerkas, data, skema, gambar, opsi) {
  opsi = opsi || {};
  var salinan = DriveApp.getFileById(templateDocId).makeCopy(namaBerkas, folder);
  var doc = DocumentApp.openById(salinan.getId()), body = doc.getBody();
  deSyaratDocs_(body, data);
  (skema.bidang || []).forEach(function (b) {
    if (b.tipe === 'daftar') deBarisBerulangDocs_(body, b.kunci, data[b.kunci] || [], data);
    if (b.tipe === 'naskah') deSisipNaskahDocs_(body, b.kunci, data[b.kunci] || '');
  });
  var adaQr = !!body.findText(deReDocs_('QR'));
  deWilayahDocs_(doc).forEach(function (w) {
    Object.keys(gambar || {}).forEach(function (k) { if (gambar[k] && gambar[k].blob) deSisipGambarDocs_(w, k, gambar[k].blob, gambar[k].lebar); });
    deGantiDocs_(w, data);
  });
  if (opsi.final && !adaQr && gambar && gambar.QR && gambar.QR.blob) {
    var pq = body.appendParagraph('');
    pq.appendInlineImage(gambar.QR.blob.copyBlob ? gambar.QR.blob.copyBlob() : gambar.QR.blob).setWidth(64).setHeight(64);
    body.appendParagraph('Disahkan secara elektronik (Persetujuan Internal ' + APP_NAME + '). Verifikasi keaslian: ' + data.URL_VERIFIKASI).editAsText().setFontSize(8).setItalic(true);
  }
  deTandaKlasifikasi_(body, opsi.klasifikasi, !opsi.final);
  doc.saveAndClose();
  return salinan;
}

// ============================================================ QR (pustaka qrcode-generator, MIT — berkas QrLib.gs)
function deQrBlob(teks, modul) {
  var qr = qrcode(0, 'M'); qr.addData(teks); qr.make();
  var dataUrl = qr.createDataURL(modul || 6, 6);
  return Utilities.newBlob(Utilities.base64Decode(dataUrl.split(',')[1]), 'image/gif', 'qr.gif');
}

// ============================================================ Data surat → peta penanda
function urlVerifikasi_(kode) {
  var fe = str_(pengaturan_('URL_FRONTEND')).replace(/\/+$/, '');
  if (fe) return fe + '/verifikasi.html?v=' + kode;
  var gas = ''; try { gas = ScriptApp.getService().getUrl() || ''; } catch (e) { }
  return gas.replace(/\/dev$/, '/exec') + '?v=' + kode;
}
function dataSurat_(s, opsi) {
  opsi = opsi || {};
  var isian = jsonAman_(s.Data_Isian, {}), tgl = keTanggal_(opsi.tanggal || s.Tanggal) || new Date();
  var unit = unitById_(s.ID_Unit) || {}, jenis = jenisById_(s.ID_Jenis) || {};
  var pj = opsi.pejabat || pejabatById_(s.ID_Pejabat) || {};
  var tembusan = jsonAman_(s.Tembusan, null) || str_(s.Tembusan).split(/\n|;/).map(function (x) { return x.trim(); }).filter(String);
  var d = {
    NOMOR: opsi.nomor || s.Nomor_Surat || '(nomor otomatis)', TANGGAL: deTanggalId(tgl), TAHUN: String(tgl.getFullYear()),
    BULAN: BULAN_ID[tgl.getMonth()], BULAN_ROMAWI: ROMAWI[tgl.getMonth()], HARI: HARI_ID[tgl.getDay()],
    JENIS_SURAT: jenis.Nama_Jenis || '', UNIT_NAMA: unit.Nama_Unit || '', UNIT_KODE: unit.Kode_Unit || '',
    PERIHAL: s.Perihal || '', TUJUAN: s.Tujuan || '', SIFAT: s.Klasifikasi_Keamanan || 'Biasa',
    TEMBUSAN: tembusan.length ? tembusan.map(function (t, i) { return (i + 1) + '. ' + t; }).join('\n') : '',
    NAMA_PEJABAT: pj.Nama || '', JABATAN: pj.Jabatan || '', NIP: pj.NIP || '', PANGKAT: pj.Pangkat || '',
    KODE_VERIFIKASI: opsi.kode || '', URL_VERIFIKASI: opsi.kode ? urlVerifikasi_(opsi.kode) : ''
  };
  ['NAMA_PEJABAT', 'JABATAN', 'NIP'].forEach(function (k) { d[k + '_1'] = d[k]; });
  PENGATURAN_BAWAAN.forEach(function (p) { if (/^INSTITUSI_/.test(p[0])) d[p[0]] = pengaturan_(p[0]); });
  Object.keys(isian).forEach(function (k) { if (!d.hasOwnProperty(k.toUpperCase()) || ['LAMPIRAN', 'ISI'].indexOf(k.toUpperCase()) >= 0) d[k.toUpperCase()] = isian[k]; });
  if (!opsi.final) { d.TTD = ''; d.QR = '[QR verifikasi — terbit saat disetujui]'; d.KODE_VERIFIKASI = '(terbit saat disetujui)'; }
  return d;
}

/** Render surat → { file (Docs salinan), pdf (Blob) }. */
function renderSurat_(s, opsi) {
  opsi = opsi || {};
  var t = cari_('Master_Template', s.ID_Template);
  if (!t) tolak_('Template surat tidak ditemukan atau sudah dihapus.');
  var skema = jsonAman_(t.Daftar_Placeholder, { bidang: [] });
  var data = dataSurat_(s, opsi), gambar = {};
  skema.bidang.forEach(function (b) {
    if (b.tipe === 'gambar' && data[b.kunci]) { try { gambar[b.kunci] = { blob: DriveApp.getFileById(data[b.kunci]).getBlob(), lebar: 120 }; } catch (e) { } data[b.kunci] = ''; }
  });
  var unit = unitById_(s.ID_Unit), kop = unit && unit.ID_Kop_Surat ? cari_('Kop_Surat', unit.ID_Kop_Surat) : null;
  if (kop && kop.ID_File_Kop) { try { gambar.KOP = { blob: DriveApp.getFileById(kop.ID_File_Kop).getBlob(), lebar: 460 }; } catch (e) { } }
  if (opsi.final) {
    gambar.QR = { blob: deQrBlob(data.URL_VERIFIKASI), lebar: 78 };
    var pj = opsi.pejabat || {};
    if (pj.ID_Spesimen_TTD) { try { var sp = DriveApp.getFileById(pj.ID_Spesimen_TTD).getBlob(); gambar.TTD = { blob: sp, lebar: 110 }; gambar.TTD_1 = { blob: sp, lebar: 110 }; } catch (e) { } }
    data.TTD = ''; data.QR = '';
  }
  var folder = opsi.folder || DriveApp.getFolderById(prop_('FOLDER_DRAF'));
  var nama = (opsi.final ? (data.NOMOR + ' — ') : '[Draf] ') + str_(s.Perihal).slice(0, 80);
  var file = deRenderDocs(t.ID_Google_Doc, folder, nama.replace(/[\/\\]/g, '-'), data, skema, gambar, { final: !!opsi.final, klasifikasi: s.Klasifikasi_Keamanan });
  var pdf = file.getAs(MimeType.PDF).setName(nama.replace(/[\/\\]/g, '-') + '.pdf');
  return { file: file, pdf: pdf, data: data };
}
