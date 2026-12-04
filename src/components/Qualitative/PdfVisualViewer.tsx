import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { Language, QualCode, QualQuotation } from '../../types/project';
import { base64ToUint8 } from '../../utils/qualitativeUtils';

interface PdfVisualViewerProps {
  lang: Language;
  pdfBase64: string;
  docContent: string;
  pageTexts?: string[];
  quotations: QualQuotation[];
  codes: QualCode[];
  focusedQuoteId?: string | null;
  onSelectQuote?: (quoteId: string) => void;
  onTextSelected: (sel: {
    startOffset: number;
    endOffset: number;
    exactText: string;
    pageNumber: number;
  }) => void;
}

interface PageCardProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  pageQuotations: QualQuotation[];
  codes: QualCode[];
  focusedQuoteId?: string | null;
  onSelectQuote?: (quoteId: string) => void;
  onSelectText: (text: string, pageNumber: number) => void;
}

const PdfPageCard: React.FC<PageCardProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  pageQuotations,
  codes,
  focusedQuoteId,
  onSelectQuote,
  onSelectText,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>({ width: 595, height: 842 });

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel?: () => void; promise: Promise<unknown> } | null = null;
    let textLayerInstance: { cancel?: () => void; render: () => Promise<unknown> } | null = null;

    const renderPage = async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        const page: PDFPageProxy = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        setDims({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) });

        const canvas = canvasRef.current;
        const textLayerEl = textLayerRef.current;
        const wrapper = wrapperRef.current;
        if (!canvas || !textLayerEl || !wrapper) return;

        wrapper.style.setProperty('--total-scale-factor', String(viewport.scale));

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        await renderTask.promise;
        if (cancelled) return;

        textLayerEl.innerHTML = '';
        textLayerInstance = new pdfjsLib.TextLayer({
          textContentSource: page.streamTextContent(),
          container: textLayerEl,
          viewport,
        });
        await textLayerInstance.render();
      } catch {
        // Ignore cancelled renders on unmount or zoom change
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
      textLayerInstance?.cancel?.();
    };
  }, [pdfDoc, pageNumber, scale]);

  const handleMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const selectedText = sel.toString().replace(/\s+/g, ' ').trim();
    if (selectedText.length < 2) return;
    const range = sel.getRangeAt(0);
    if (!textLayerRef.current?.contains(range.commonAncestorContainer)) return;
    onSelectText(selectedText, pageNumber);
  };

  return (
    <div
      id={`pdf-page-${pageNumber}`}
      className="flex flex-col items-center gap-2"
      data-testid={`pdf-page-${pageNumber}`}
    >
      <div
        ref={wrapperRef}
        onMouseUp={handleMouseUp}
        style={{ width: `${dims.width}px`, height: `${dims.height}px` }}
        className="relative bg-white shadow-md border border-stone-300 dark:border-slate-700 rounded-sm overflow-hidden select-text"
      >
        <canvas ref={canvasRef} className="block" />
        <div ref={textLayerRef} className="textLayer" />
      </div>

      <div className="w-full max-w-[760px] flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-mono tabular-nums">Halaman {pageNumber}</span>
        {pageQuotations.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pageQuotations.map((q) =>
              q.codeIds.map((cid) => {
                const code = codes.find((c) => c.id === cid);
                if (!code) return null;
                const isSelected = focusedQuoteId === q.id;
                return (
                  <button
                    key={`${q.id}_${cid}`}
                    type="button"
                    onClick={() => onSelectQuote?.(q.id)}
                    title={q.comment ? `#${code.name} — ${q.comment}` : `Klik untuk lihat alasan #${code.name}`}
                    style={{
                      backgroundColor: isSelected ? `${code.color}30` : `${code.color}18`,
                      color: code.color,
                      borderColor: isSelected ? code.color : `${code.color}55`,
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-all ${
                      isSelected ? 'ring-2 ring-offset-1 ring-amber-400' : 'hover:opacity-85'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: code.color }}
                    />
                    <span>#{code.name}</span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const PdfVisualViewer: React.FC<PdfVisualViewerProps> = ({
  lang,
  pdfBase64,
  docContent,
  pageTexts,
  quotations,
  codes,
  focusedQuoteId,
  onSelectQuote,
  onTextSelected,
}) => {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let loadingTaskRef: { destroy: () => Promise<void> } | null = null;

    const load = async () => {
      setLoadError(null);
      try {
        const pdfjsLib = await import('pdfjs-dist');
        if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url
          ).toString();
        }
        const bytes = base64ToUint8(pdfBase64);
        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        loadingTaskRef = loadingTask;
        const doc = await loadingTask.promise;
        if (!active) {
          loadingTask.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
      } catch (err) {
        if (active) setLoadError((err as Error).message || 'Gagal merender file PDF.');
      }
    };

    load();
    return () => {
      active = false;
      loadingTaskRef?.destroy().catch(() => {});
    };
  }, [pdfBase64]);

  const jumpToPage = (p: number) => {
    const clamped = Math.max(1, Math.min(numPages, p));
    setCurrentPage(clamped);
    const el = document.getElementById(`pdf-page-${clamped}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectFromPage = (selectedText: string, pageNumber: number) => {
    // Resolve offset inside docContent accurately for report & quote alignment
    let hintOffset = 0;
    if (pageTexts && pageNumber > 1) {
      for (let i = 0; i < pageNumber - 1 && i < pageTexts.length; i++) {
        hintOffset += pageTexts[i].length + 2;
      }
    }
    const normalizedDoc = docContent;
    let idx = normalizedDoc.indexOf(selectedText, Math.max(0, hintOffset - 40));
    if (idx === -1) {
      idx = normalizedDoc.toLowerCase().indexOf(selectedText.toLowerCase());
    }
    const startOffset = idx !== -1 ? idx : hintOffset;
    onTextSelected({
      startOffset,
      endOffset: startOffset + selectedText.length,
      exactText: selectedText,
      pageNumber,
    });
  };

  if (loadError) {
    return (
      <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-4 text-xs text-red-700 dark:text-red-300">
        {loadError}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100/90 dark:bg-slate-950 flex flex-col overflow-hidden">
      {/* PDF Toolbar */}
      <div className="bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <FileText className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            PDF Visual Reader
          </span>
          {numPages > 0 && (
            <div className="flex items-center gap-1 ml-2">
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Halaman sebelumnya"
                className="p-1 rounded border border-stone-200 dark:border-slate-700 disabled:opacity-40 hover:bg-stone-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] tabular-nums px-1.5">
                {currentPage} / {numPages}
              </span>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= numPages}
                aria-label="Halaman berikutnya"
                className="p-1 rounded border border-stone-200 dark:border-slate-700 disabled:opacity-40 hover:bg-stone-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.75, Number((s - 0.15).toFixed(2))))}
            aria-label="Perkecil PDF"
            className="p-1.5 rounded border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] tabular-nums w-12 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.15).toFixed(2))))}
            aria-label="Perbesar PDF"
            className="p-1.5 rounded border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable PDF Pages */}
      <div className="max-h-[680px] overflow-auto p-4 sm:p-6 space-y-6">
        {!pdfDoc ? (
          <div className="py-16 text-center text-xs text-slate-500">
            {lang === 'id' ? 'Memuat halaman PDF visual...' : 'Rendering PDF pages...'}
          </div>
        ) : (
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageCard
              key={pageNum}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              scale={scale}
              pageQuotations={quotations.filter((q) => q.pageNumber === pageNum)}
              codes={codes}
              focusedQuoteId={focusedQuoteId}
              onSelectQuote={onSelectQuote}
              onSelectText={handleSelectFromPage}
            />
          ))
        )}
      </div>
    </div>
  );
};
