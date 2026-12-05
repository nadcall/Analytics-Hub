import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { Language, WorkspaceModule } from '../types/project';

export interface TourStepDef {
  id: string;
  selector: string;
  titleId: string;
  titleEn: string;
  bodyId: string;
  bodyEn: string;
  preferredSide?: 'bottom' | 'top' | 'right' | 'left';
}

interface Props {
  lang: Language;
  isOpen: boolean;
  screen: 'hub' | 'workspace';
  activeModule?: WorkspaceModule;
  onClose: (dontShowAgain?: boolean) => void;
}

const HUB_TOUR_STEPS: TourStepDef[] = [
  {
    id: 'hub-quant',
    selector: '[data-tour="hub-quant"]',
    titleId: 'Klik Ini: Riset Kuantitatif',
    titleEn: 'Click Here: Quantitative Research',
    bodyId:
      'Untuk mengolah data angka, kuesioner, Excel/CSV, SPSS (.sav), atau Stata (.dta), lalu menjalankan uji T, ANOVA, korelasi, dan regresi.',
    bodyEn:
      'Use this for numeric datasets, surveys, Excel/CSV, SPSS (.sav), or Stata (.dta) with T-tests, ANOVA, correlation, and regression.',
    preferredSide: 'bottom',
  },
  {
    id: 'hub-qual',
    selector: '[data-tour="hub-qual"]',
    titleId: 'Klik Ini: Kualitatif & Wawancara',
    titleEn: 'Click Here: Qualitative & Interviews',
    bodyId:
      'Untuk unggah transkrip/PDF wawancara, bikin codebook, blok pembicara otomatis, Network View, Kotak Hierarki NVivo, hingga laporan Bab IV.',
    bodyEn:
      'Upload interview transcripts/PDFs, code themes, auto-block speakers, map Network Views & NVivo hierarchy boxes, and draft reports.',
    preferredSide: 'bottom',
  },
  {
    id: 'hub-mixed',
    selector: '[data-tour="hub-mixed"]',
    titleId: 'Klik Ini: Mixed Methods',
    titleEn: 'Click Here: Mixed Methods',
    bodyId:
      'Pilih jalur ini kalau penelitianmu menggabungkan olah data angka statistik sekaligus transkrip wawancara dalam satu file proyek.',
    bodyEn:
      'Choose this track if your study combines quantitative statistics and qualitative interviews in one project.',
    preferredSide: 'bottom',
  },
  {
    id: 'hub-recent',
    selector: '[data-tour="hub-recent"]',
    titleId: 'Daftar Proyek Lokal Anda',
    titleEn: 'Your Local Projects List',
    bodyId:
      'Semua proyek yang pernah dibuat otomatis tersimpan di browser perangkat ini. Tinggal klik tombol Buka untuk lanjut mengerjakan riset terakhir.',
    bodyEn:
      'Every project you create is saved locally in your browser. Click Open anytime to resume where you left off.',
    preferredSide: 'top',
  },
  {
    id: 'hub-open-nad',
    selector: '[data-tour="hub-open-nad"]',
    titleId: 'Klik Ini: Buka File .nad dari PC',
    titleEn: 'Click Here: Open .nad File',
    bodyId:
      'Punya file riset .nad dari komputer atau kiriman rekan? Klik tombol ini untuk membukanya langsung (mendukung enkripsi sandi).',
    bodyEn:
      'Have a .nad research archive saved on disk? Click here to load it directly (supports password-encrypted files).',
    preferredSide: 'top',
  },
  {
    id: 'hub-restore-zip',
    selector: '[data-tour="hub-restore-zip"]',
    titleId: 'Klik Ini: Pulihkan Backup .zip',
    titleEn: 'Click Here: Restore .zip Backup',
    bodyId:
      'Untuk mengembalikan proyek dari arsip cadangan .zip biasa ke dalam ruang kerja AnalyticsHub.',
    bodyEn:
      'Restore a project back into your AnalyticsHub workspace from a plain .zip backup archive.',
    preferredSide: 'top',
  },
  {
    id: 'hub-privacy',
    selector: '[data-tour="hub-privacy"]',
    titleId: 'Cek Status Data 100% Lokal',
    titleEn: '100% Local Data Notice',
    bodyId:
      'Klik label ini kapan saja untuk melihat lokasi penyimpanan lokal perangkat Anda dan memahami risiko privasi saat memakai fitur AI.',
    bodyEn:
      'Click this anytime to review local device storage guarantees and privacy terms for optional AI features.',
    preferredSide: 'bottom',
  },
];

const WORKSPACE_TOUR_STEPS: TourStepDef[] = [
  {
    id: 'ws-sidebar-nav',
    selector: '[data-tour="ws-sidebar-nav"]',
    titleId: 'Menu Modul Workspace',
    titleEn: 'Workspace Modules Menu',
    bodyId:
      'Klik menu di sebelah kiri ini untuk pindah bagian: Data Editor / Wawancara, Uji Statistik, Konsol, atau penyusun Laporan Bab IV.',
    bodyEn:
      'Switch between Data Editor or Interviews, Statistical Tests, Console, and the Chapter IV Report builder from here.',
    preferredSide: 'right',
  },
  {
    id: 'ws-style-switcher',
    selector: '[data-tour="ws-style-switcher"]',
    titleId: 'Klik Ini: Ganti Gaya SPSS / JASP / Stata / R',
    titleEn: 'Click Here: Switch SPSS / JASP / Stata / R',
    bodyId:
      'Ubah tata letak editor data agar terasa seperti SPSS, JASP, Stata, atau R langsung dari bar atas.',
    bodyEn:
      'Switch the data workspace layout between Unified, SPSS, JASP, Stata, or R styles on the fly.',
    preferredSide: 'bottom',
  },
  {
    id: 'ws-nav-qualitative',
    selector: '[data-tour="ws-nav-qualitative"]',
    titleId: 'Masuk ke Wawancara & Koding',
    titleEn: 'Open Interviews & Coding',
    bodyId:
      'Di sini kamu bisa unggah transkrip, blok pembicara otomatis, atur Network View (klik kotak untuk tarik garis/hapus), dan susun Kotak Hierarki NVivo.',
    bodyEn:
      'Upload transcripts, auto-block speakers, map Network View links/nodes, and organize NVivo Hierarchy Boxes.',
    preferredSide: 'right',
  },
  {
    id: 'ws-speaker-btn',
    selector: '[data-testid="toggle-speaker-classifier-btn"]',
    titleId: 'Klik Ini: Blok Pembicara Otomatis',
    titleEn: 'Click Here: Auto-Block Speakers',
    bodyId:
      'Ketik nama pembicara (mis. Pembawa Acara atau Narasumber) untuk otomatis memblokir dan mengelompokkan seluruh kutipannya dalam sekali klik.',
    bodyEn:
      'Type a speaker name to automatically highlight and group every turn they speak across the transcript.',
    preferredSide: 'bottom',
  },
  {
    id: 'ws-nav-report',
    selector: '[data-tour="ws-nav-report"]',
    titleId: 'Masuk ke Laporan Bab IV & Full Power AI',
    titleEn: 'Open Chapter IV Report & AI',
    bodyId:
      'Klik menu ini untuk menyusun format Bab IV Skripsi/Tesis/Disertasi lengkap dengan peta visual dan ekspor ke Word (.docx).',
    bodyEn:
      'Compile Thesis/Dissertation Chapter IV manuscripts with visual figures and export directly to Word (.docx).',
    preferredSide: 'right',
  },
  {
    id: 'ws-rebuild-local-bab4',
    selector: '[data-testid="btn-rebuild-local-bab4"]',
    titleId: 'Klik Ini: Susun Bab IV Lokal (Tanpa AI)',
    titleEn: 'Click Here: Local Chapter IV (No AI)',
    bodyId:
      'Menyusun naskah Bab IV beserta tabel & grafik langsung di perangkat Anda dari hasil koding/uji lokal tanpa mengirim data ke server AI.',
    bodyEn:
      'Generates Chapter IV prose, tables, and visuals locally on your device without sending any data to AI.',
    preferredSide: 'bottom',
  },
  {
    id: 'ws-full-power-ai',
    selector: '[data-testid="btn-full-power-ai"]',
    titleId: 'Klik Ini: Full Power AI → Bab IV',
    titleEn: 'Click Here: Full Power AI → Ch. IV',
    bodyId:
      'Isi Prodi & Aspek Penelitian lalu klik ini agar AI menyusun codebook, mengkoding dokumen, membuat Network View, hingga Bab IV dengan progress bar.',
    bodyEn:
      'Fill in your Study Program & Research Aspects, then run Full Power AI for end-to-end coding, network, and Chapter IV drafting.',
    preferredSide: 'bottom',
  },
  {
    id: 'ws-save-nad',
    selector: '[data-tour="ws-save-nad"]',
    titleId: 'Klik Ini: Simpan Proyek (.nad)',
    titleEn: 'Click Here: Save Project (.nad)',
    bodyId:
      'Simpan seluruh dataset, transkrip, koding, Network View, dan laporanmu ke satu file .nad portabel di komputer.',
    bodyEn:
      'Save all datasets, transcripts, codes, network maps, and reports into one portable .nad file on disk.',
    preferredSide: 'bottom',
  },
  {
    id: 'ws-more-menu',
    selector: '[data-tour="ws-more-menu"]',
    titleId: 'Klik Titik Tiga: Sandi Enkripsi & .zip',
    titleEn: 'Click More: Password Lock & .zip',
    bodyId:
      'Buka menu ini untuk mengunci file .nad dengan enkripsi sandi AES-GCM, Simpan Sebagai, atau ekspor cadangan .zip.',
    bodyEn:
      'Open this menu to add AES-GCM password protection, Save As, or export a plain .zip backup.',
    preferredSide: 'bottom',
  },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

function isRectVisible(rect: DOMRect | null): rect is DOMRect {
  return Boolean(rect && rect.width > 4 && rect.height > 4);
}

export const OnboardingTour: React.FC<Props> = ({
  lang,
  isOpen,
  screen,
  activeModule,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(true);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const [domScanTick, setDomScanTick] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setDomScanTick((n) => n + 1);
    const t1 = window.setTimeout(() => setDomScanTick((n) => n + 1), 80);
    const t2 = window.setTimeout(() => setDomScanTick((n) => n + 1), 280);
    const t3 = window.setTimeout(() => setDomScanTick((n) => n + 1), 520);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [isOpen, screen, activeModule]);

  // Filter steps dynamically to targets currently rendered & visible in DOM
  const activeSteps = useMemo(() => {
    if (!isOpen) return [];
    void domScanTick;
    const pool = screen === 'hub' ? HUB_TOUR_STEPS : WORKSPACE_TOUR_STEPS;
    const filtered = pool.filter((s) => {
      const el = document.querySelector(s.selector);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return isRectVisible(r);
    });
    return filtered.length > 0 ? filtered : pool.slice(0, 1);
  }, [isOpen, screen, activeModule, domScanTick]);

  useEffect(() => {
    if (isOpen) {
      setStepIdx(0);
    }
  }, [isOpen, screen]);

  const currentStep = activeSteps[Math.min(stepIdx, Math.max(0, activeSteps.length - 1))];

  const measureTarget = useCallback(() => {
    if (!isOpen || !currentStep) {
      setTargetRect(null);
      return;
    }
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (!isRectVisible(r)) {
      setTargetRect(null);
      return;
    }
    setTargetRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }, [isOpen, currentStep]);

  // Scroll target smoothly into view when step changes, then measure
  useEffect(() => {
    if (!isOpen || !currentStep) return;
    const el = document.querySelector(currentStep.selector);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    measureTarget();
    const t1 = window.setTimeout(measureTarget, 120);
    const t2 = window.setTimeout(measureTarget, 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isOpen, currentStep, measureTarget]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    measureTarget();
    const onResizeOrScroll = () => measureTarget();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [isOpen, measureTarget]);

  // Keyboard navigation (Escape, ArrowRight, ArrowLeft)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(dontShowAgain);
      else if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(activeSteps.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, dontShowAgain, onClose, activeSteps.length]);

  // Compute clamped popover coordinates next to highlighted element
  const popoverPlacement = useMemo(() => {
    const cardW = Math.min(332, viewport.w - 24);
    const estCardH = 216;
    const margin = 12;
    const gap = 14;

    if (!targetRect) {
      return {
        top: Math.max(margin, viewport.h - estCardH - 24),
        left: Math.max(margin, (viewport.w - cardW) / 2),
        width: cardW,
        side: 'bottom' as const,
      };
    }

    const spaceBelow = viewport.h - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewport.w - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    let side = currentStep?.preferredSide ?? 'bottom';
    if (side === 'right' && spaceRight < cardW + gap + margin) {
      side = spaceBelow >= estCardH + gap ? 'bottom' : 'top';
    } else if (side === 'left' && spaceLeft < cardW + gap + margin) {
      side = spaceBelow >= estCardH + gap ? 'bottom' : 'top';
    } else if (side === 'bottom' && spaceBelow < estCardH + gap && spaceAbove >= estCardH + gap) {
      side = 'top';
    } else if (side === 'top' && spaceAbove < estCardH + gap && spaceBelow >= estCardH + gap) {
      side = 'bottom';
    }

    let top = targetRect.top + targetRect.height + gap;
    let left = targetRect.left;

    if (side === 'top') {
      top = targetRect.top - estCardH - gap;
      left = targetRect.left + targetRect.width / 2 - cardW / 2;
    } else if (side === 'bottom') {
      top = targetRect.top + targetRect.height + gap;
      left = targetRect.left + targetRect.width / 2 - cardW / 2;
    } else if (side === 'right') {
      top = targetRect.top + Math.min(24, targetRect.height / 4);
      left = targetRect.left + targetRect.width + gap;
    } else if (side === 'left') {
      top = targetRect.top + Math.min(24, targetRect.height / 4);
      left = targetRect.left - cardW - gap;
    }

    left = Math.max(margin, Math.min(viewport.w - cardW - margin, left));
    top = Math.max(margin, Math.min(viewport.h - estCardH - margin, top));

    return { top, left, width: cardW, side };
  }, [targetRect, viewport, currentStep]);

  if (!isOpen || !currentStep) return null;

  const isLast = stepIdx >= activeSteps.length - 1;
  const pad = 6;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 pointer-events-auto"
          data-testid="onboarding-tour"
          role="dialog"
          aria-modal="false"
          aria-label={lang === 'id' ? 'Panduan Interaktif Dashboard' : 'Interactive Onboarding Tour'}
        >
          {/* Clickable subtle backdrop overlay when no target, or spotlight cutout around target */}
          {targetRect ? (
            <motion.div
              key="spotlight-ring"
              initial={false}
              animate={{
                top: Math.max(4, targetRect.top - pad),
                left: Math.max(4, targetRect.left - pad),
                width: targetRect.width + pad * 2,
                height: targetRect.height + pad * 2,
              }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              onClick={() => onClose(dontShowAgain)}
              style={{
                boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.52)',
              }}
              className="fixed rounded-xl ring-2 ring-[#14B8A6] pointer-events-none"
            />
          ) : (
            <div
              onClick={() => onClose(dontShowAgain)}
              className="fixed inset-0 bg-slate-950/45"
            />
          )}

          {/* Click-outside catcher outside the coachmark */}
          <div
            className="fixed inset-0"
            onClick={() => onClose(dontShowAgain)}
            aria-hidden="true"
          />

          {/* Compact Floating Coachmark Anchored Next to Target */}
          <motion.div
            key={currentStep.id}
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{
              opacity: 1,
              y: 0,
              scale: 1,
              top: popoverPlacement.top,
              left: popoverPlacement.left,
              width: popoverPlacement.width,
            }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            data-testid="onboarding-coachmark"
            className="fixed z-10 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 p-4 shadow-2xl text-slate-900 dark:text-slate-100"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'id' ? 'Onboarding Interaktif' : 'Interactive Onboarding'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {stepIdx + 1}/{activeSteps.length}
                </span>
                <button
                  type="button"
                  onClick={() => onClose(dontShowAgain)}
                  aria-label={lang === 'id' ? 'Tutup onboarding' : 'Close onboarding'}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Step Progress Bars */}
            <div className="flex items-center gap-1 mt-2.5">
              {activeSteps.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStepIdx(idx)}
                  aria-label={`Langkah ${idx + 1}`}
                  className={`flex-1 h-1 rounded-full transition-colors ${
                    idx === stepIdx
                      ? 'bg-[#0F766E] dark:bg-teal-400'
                      : idx < stepIdx
                        ? 'bg-teal-600/35 dark:bg-teal-500/40'
                        : 'bg-stone-200 dark:bg-slate-800 hover:bg-stone-300 dark:hover:bg-slate-700'
                  }`}
                />
              ))}
            </div>

            {/* Target Explanation */}
            <div className="mt-3 space-y-1.5">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white leading-snug">
                {lang === 'id' ? currentStep.titleId : currentStep.titleEn}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'id' ? currentStep.bodyId : currentStep.bodyEn}
              </p>
            </div>

            {/* Footer Controls */}
            <div className="mt-3.5 pt-2.5 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShowAgain}
                  onChange={(e) => setDontShowAgain(e.target.checked)}
                  className="rounded border-stone-300 dark:border-slate-700 text-[#0F766E] focus:ring-[#0F766E]"
                />
                <span>{lang === 'id' ? 'Jangan tampil lagi' : "Don't auto-show"}</span>
              </label>

              <div className="flex items-center gap-1">
                {!isLast && (
                  <button
                    type="button"
                    onClick={() => onClose(dontShowAgain)}
                    className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
                  >
                    {lang === 'id' ? 'Lewati' : 'Skip'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={stepIdx === 0}
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                  aria-label={lang === 'id' ? 'Sebelumnya' : 'Back'}
                  className="p-1.5 rounded-md border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-35"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                {!isLast ? (
                  <button
                    type="button"
                    onClick={() => setStepIdx((i) => Math.min(activeSteps.length - 1, i + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
                  >
                    <span>{lang === 'id' ? 'Lanjut' : 'Next'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onClose(dontShowAgain)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
                  >
                    <span>{lang === 'id' ? 'Selesai' : 'Done'}</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
