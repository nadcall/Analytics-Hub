async (page) => {
  const assert = (cond, msg) => {
    if (!cond) throw new Error('VERIFY FAIL: ' + msg);
  };

  // 1. Start from ProjectHub (?autostart=1 skips landing screen)
  await page.getByRole('button', { name: /Kualitatif & Wawancara/i }).click();
  await page.locator('#new-proj-name').fill('Studi Layanan Posyandu');
  await page.locator('[role="dialog"] button[type="submit"]').click();

  // Wait until Qualitative Workspace opens
  await page.getByRole('button', { name: /Matriks & Word Cloud/i }).waitFor({ state: 'visible', timeout: 8000 });

  // 2. Add 2 Interview Transcripts
  const addTranscript = async (title, participant, content) => {
    await page.getByRole('button', { name: /^Tambah$/i }).click();
    await page.getByRole('button', { name: /Buat Transkrip Wawancara/i }).first().click();
    await page.getByPlaceholder(/Wawancara 01/i).fill(title);
    await page.getByPlaceholder(/Nama\/Kode Narasumber/i).fill(participant);
    await page.getByPlaceholder(/Tempel atau ketik transkrip/i).fill(content);
    await page.getByRole('button', { name: /Simpan Transkrip/i }).click();
    await page.waitForTimeout(250);
  };

  await addTranscript(
    'Wawancara Budi',
    'Budi',
    'Biaya transportasi ke puskesmas cukup memberatkan warga desa setiap bulan. Namun dukungan kader posyandu yang ramah dan sigap membuat warga tetap rutin kontrol kesehatan di posyandu.'
  );
  await addTranscript(
    'Wawancara Sari',
    'Sari',
    'Dukungan kader sangat membantu ibu-ibu memahami jadwal kontrol kesehatan rutin walaupun jarak tempuh ke puskesmas cukup jauh dan biaya ojek mahal.'
  );

  // 3. Create 2 Document Groups (Laki-laki & Perempuan)
  const createGroup = async (name, docTitleToCheck) => {
    await page.getByTestId('add-doc-group-btn').click();
    const modal = page.getByTestId('doc-group-modal');
    await modal.waitFor({ state: 'visible' });
    await modal.getByPlaceholder(/Contoh: Laki-laki/i).fill(name);
    await modal.locator('label', { hasText: docTitleToCheck }).locator('input[type="checkbox"]').check();
    await modal.getByRole('button', { name: /Simpan Grup/i }).click();
    await modal.waitFor({ state: 'hidden' });
  };

  await createGroup('Laki-laki', 'Wawancara Budi');
  await createGroup('Perempuan', 'Wawancara Sari');

  const filterBarText = await page.getByTestId('doc-group-filter-bar').innerText();
  assert(filterBarText.includes('Laki-laki') && filterBarText.includes('Perempuan'), 'Group filter bar missing Laki-laki or Perempuan');

  // 4. Create 3 Codebook Codes
  const addCode = async (name, def) => {
    await page.getByRole('button', { name: /^Code$/i }).click();
    await page.getByPlaceholder(/Hambatan Akses/i).fill(name);
    await page.getByPlaceholder(/Kapan code ini diterapkan/i).fill(def);
    await page.getByRole('button', { name: /Simpan Code/i }).click();
    await page.waitForTimeout(200);
  };

  await addCode('Biaya Transportasi', 'Kendala ongkos dan biaya menuju fasilitas kesehatan');
  await addCode('Dukungan Kader', 'Peran kader membantu dan mengedukasi warga');
  await addCode('Kepatuhan Kontrol', 'Keteraturan warga hadir memeriksakan kesehatan');

  // 5. Select text in Wawancara Budi & apply two codes (co-occurrence!)
  await page.locator('aside').getByText('Wawancara Budi').click();
  await page.waitForTimeout(200);

  const selectTextInReader = async (substring) => {
    const ok = await page.evaluate((sub) => {
      const reader = document.querySelector('[data-testid="transcript-reader"]');
      if (!reader) return false;
      const walker = document.createTreeWalker(reader, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const idx = node.textContent.indexOf(sub);
        if (idx !== -1) {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + sub.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          reader.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          return true;
        }
      }
      return false;
    }, substring);
    assert(ok, 'Could not find substring in transcript reader: ' + substring);
  };

  await selectTextInReader('Biaya transportasi ke puskesmas cukup memberatkan warga desa');
  let codingModal = page.getByTestId('coding-popup-modal');
  await codingModal.waitFor({ state: 'visible', timeout: 5000 });
  await codingModal.getByRole('button', { name: /Biaya Transportasi/i }).click();
  await codingModal.getByRole('button', { name: /Dukungan Kader/i }).click();
  await codingModal.getByRole('button', { name: /Simpan Coding/i }).click();
  await codingModal.waitFor({ state: 'hidden' });

  await selectTextInReader('dukungan kader posyandu yang ramah dan sigap membuat warga tetap rutin kontrol kesehatan');
  codingModal = page.getByTestId('coding-popup-modal');
  await codingModal.waitFor({ state: 'visible', timeout: 5000 });
  await codingModal.getByRole('button', { name: /Dukungan Kader/i }).click();
  await codingModal.getByRole('button', { name: /Kepatuhan Kontrol/i }).click();
  await codingModal.getByRole('button', { name: /Simpan Coding/i }).click();
  await codingModal.waitFor({ state: 'hidden' });

  // Switch to Wawancara Sari and code one quotation
  await page.locator('aside').getByText('Wawancara Sari').click();
  await page.waitForTimeout(250);
  await selectTextInReader('Dukungan kader sangat membantu ibu-ibu memahami jadwal kontrol kesehatan rutin');
  codingModal = page.getByTestId('coding-popup-modal');
  await codingModal.waitFor({ state: 'visible', timeout: 5000 });
  await codingModal.getByRole('button', { name: /Dukungan Kader/i }).click();
  await codingModal.getByRole('button', { name: /Kepatuhan Kontrol/i }).click();
  await codingModal.getByRole('button', { name: /Simpan Coding/i }).click();
  await codingModal.waitFor({ state: 'hidden' });

  // 6. Test Matriks & Word Cloud tab
  await page.getByRole('button', { name: /Matriks & Word Cloud/i }).click();
  const matrixSec = page.getByTestId('modern-matrix-section');
  await matrixSec.waitFor({ state: 'visible' });

  // Test Keterikatan Kode inspector + click co-occurrence cell
  const linkageInspector = page.getByTestId('code-linkage-inspector');
  await linkageInspector.waitFor({ state: 'visible' });
  const cellToClick = matrixSec.locator('tbody td.cursor-pointer').first();
  await cellToClick.click();
  await page.waitForTimeout(200);
  const linkageText = await linkageInspector.innerText();
  assert(linkageText.includes('Keterikatan:'), 'Linkage inspector missing Jaccard percentage');

  // Switch to Grup Dokumen mode & toggle %
  await matrixSec.getByRole('button', { name: /Grup Dokumen \(2\)/i }).click();
  await page.waitForTimeout(200);
  const groupTblText = await matrixSec.innerText();
  assert(groupTblText.includes('Laki-laki') && groupTblText.includes('Perempuan'), 'Group matrix missing Laki-laki/Perempuan columns');
  await matrixSec.getByRole('button', { name: /Tampilan:/i }).click();
  await page.waitForTimeout(150);

  const cdp = await page.context().newCDPSession(page);
  const snapCdp = async () => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    return data;
  };

  // Switch back to Keterikatan Kode
  await matrixSec.getByRole('button', { name: /Keterikatan Kode/i }).click();
  await page.waitForTimeout(300);
  const matrixPng = await snapCdp();

  // 7. Test Network View & Auto-Hubungkan Logis
  await page.getByRole('button', { name: /Network View/i }).click();
  await page.getByTestId('network-view-svg').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Auto-Hubungkan Logis/i }).click();
  await page.waitForTimeout(350);

  const clickableEdge = page.locator('[data-testid="network-view-svg"] g.cursor-pointer').first();
  await clickableEdge.click({ force: true });
  const relInspector = page.getByTestId('network-relation-inspector');
  await relInspector.waitFor({ state: 'visible' });
  const relInspectorText = await relInspector.innerText();
  assert(relInspectorText.includes('Logika Hubungan:'), 'Relation inspector missing Logika Hubungan explanation');
  const networkPng = await snapCdp();

  // 8. Navigate to Laporan Penelitian & verify Word Count, Charts, Matrix & Relations
  await page.locator('aside[aria-label="Navigasi Workspace"]').getByRole('button', { name: /Laporan Penelitian/i }).click();
  await page.getByRole('button', { name: /Susun Laporan dari Data/i }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Susun Laporan dari Data/i }).click();
  await page.waitForTimeout(350);

  const preview = page.getByTestId('report-academic-preview');
  const previewText = await preview.innerText();
  assert(previewText.includes('Analisis Frekuensi Kata'), 'Report missing Word Count section');
  assert(previewText.includes('Matriks Kode × Grup Dokumen'), 'Report missing Group Matrix section');
  assert(previewText.includes('Model Konseptual & Logika Hubungan'), 'Report missing Network Relations section');

  await page.getByTestId('report-visual-appendix').waitFor({ state: 'visible' });
  await page.getByTestId('report-wordcount-chart').waitFor({ state: 'visible' });
  await page.getByTestId('report-code-freq-chart').waitFor({ state: 'visible' });
  await page.getByTestId('report-group-matrix-heatmap').waitFor({ state: 'visible' });
  await page.getByTestId('report-cooccurrence-heatmap').waitFor({ state: 'visible' });
  await page.getByTestId('report-network-snapshot').waitFor({ state: 'visible' });

  // Scroll preview to show the Visual Appendix charts, heatmaps & network diagram clearly
  await page.getByTestId('report-visual-appendix').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const reportPng = await snapCdp();

  return JSON.stringify({
    __verifyTag: 'ANALYTICS_HUB_OK',
    status: 'ALL_VERIFICATION_JOURNEYS_PASSED',
    linkageSnippet: linkageText.slice(0, 140),
    relInspectorSnippet: relInspectorText.slice(0, 140),
    reportSections: {
      hasWordCount: previewText.includes('Analisis Frekuensi Kata'),
      hasGroupMatrix: previewText.includes('Matriks Kode × Grup Dokumen'),
      hasRelations: previewText.includes('Model Konseptual & Logika Hubungan'),
    },
    matrixPng,
    networkPng,
    reportPng,
  });
}
