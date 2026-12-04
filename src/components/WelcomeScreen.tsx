import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  Layers,
  Moon,
  Sun,
} from 'lucide-react';
import { Language, ThemeMode, UserProfile } from '../types/project';
import { signInLocalGuest } from '../db/localDb';

interface Props {
  lang: Language;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onStart: (user: UserProfile) => void;
  onOpenNadDirect: (user: UserProfile) => void;
}

interface GallerySlide {
  src: string;
  altId: string;
  altEn: string;
  trackId: string;
  trackEn: string;
  titleId: string;
  titleEn: string;
  captionId: string;
  captionEn: string;
}

const GALLERY_SLIDES: GallerySlide[] = [
  {
    src: '/src/assets/images/indo_research_studio_1796217932493.jpg',
    altId: 'Studio riset peneliti dengan buku dan catatan analitik',
    altEn: 'Research studio desk with books and analytical notes',
    trackId: 'Ruang Riset Terpadu',
    trackEn: 'Unified Research Studio',
    titleId: 'Kuantitatif, Kualitatif & Laporan dalam Satu Berkas',
    titleEn: 'Quantitative, Qualitative & Reports in One File',
    captionId: 'Seluruh dataset, transkrip, dan naskah tersimpan lokal dalam format .nad.',
    captionEn: 'Datasets, transcripts, and manuscripts stay locally inside your .nad file.',
  },
  {
    src: '/src/assets/images/research_interview_cafe_1796354502370.jpg',
    altId: 'Dua peneliti berdiskusi menelaah transkrip wawancara lapangan',
    altEn: 'Two researchers reviewing field interview transcripts',
    trackId: 'Kualitatif & Wawancara',
    trackEn: 'Qualitative & Interviews',
    titleId: 'Coding Transkrip, PDF & Peta Hubungan Konsep',
    titleEn: 'Transcript Coding, PDF Markup & Concept Networks',
    captionId: 'Tandai kutipan, kelola codebook berjenjang, dan susun matriks tema.',
    captionEn: 'Highlight quotations, manage hierarchical codebooks, and build theme matrices.',
  },
  {
    src: '/src/assets/images/research_data_workspace_1796354502450.jpg',
    altId: 'Meja kerja analisis statistik dengan grafik dan manuskrip riset',
    altEn: 'Statistical analysis desk with charts and research manuscript',
    trackId: 'Analisis Statistik',
    trackEn: 'Statistical Analysis',
    titleId: 'Uji Hipotesis, Regresi & Konsol R / Stata Interaktif',
    titleEn: 'Hypothesis Tests, Regression & Interactive R / Stata',
    captionId: 'Jalankan uji T, ANOVA, korelasi, dan regresi dengan tabel bergaya APA.',
    captionEn: 'Run T-tests, ANOVA, correlation, and regression with APA-ready tables.',
  },
  {
    src: '/src/assets/images/research_library_archive_1796354502517.jpg',
    altId: 'Ruang baca arsip perpustakaan riset akademik yang tenang',
    altEn: 'Quiet sunlit academic research library reading room',
    trackId: 'Naskah & Publikasi',
    trackEn: 'Manuscripts & Publishing',
    titleId: 'Susun Laporan Penelitian & Ekspor ke DOCX',
    titleEn: 'Draft Full Research Reports & Export to DOCX',
    captionId: 'Gabungkan temuan statistik, kutipan wawancara, dan lampiran visual otomatis.',
    captionEn: 'Combine statistical tables, interview quotes, and visual appendices seamlessly.',
  },
  {
    src: '/src/assets/images/indo_fieldwork_desk_1796217932920.jpg',
    altId: 'Meja catatan riset lapangan dengan buku dan perangkat kerja',
    altEn: 'Fieldwork research desk with notebooks and field notes',
    trackId: 'Privasi 100% Lokal',
    trackEn: '100% Local Privacy',
    titleId: 'Bekerja Offline Tanpa Unggah Data ke Cloud',
    titleEn: 'Work Offline Without Uploading Data to the Cloud',
    captionId: 'Data tersimpan di IndexedDB perangkat dan dapat dienkripsi AES-GCM.',
    captionEn: 'Stored directly on your device with optional AES-GCM .nad encryption.',
  },
];

const SLIDE_INTERVAL_MS = 5500;

export const WelcomeScreen: React.FC<Props> = ({
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onStart,
  onOpenNadDirect,
}) => {
  const [busy, setBusy] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedSlides, setFailedSlides] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % GALLERY_SLIDES.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  const handleStart = async () => {
    setBusy(true);
    try {
      const user = await signInLocalGuest();
      onStart(user);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNad = async () => {
    setBusy(true);
    try {
      const user = await signInLocalGuest();
      onOpenNadDirect(user);
    } finally {
      setBusy(false);
    }
  };

  const currentSlide = GALLERY_SLIDES[activeSlide];

  const goPrev = () => {
    setActiveSlide((prev) => (prev - 1 + GALLERY_SLIDES.length) % GALLERY_SLIDES.length);
  };

  const goNext = () => {
    setActiveSlide((prev) => (prev + 1) % GALLERY_SLIDES.length);
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Top Bar: Clean 3-Zone Contract */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-8 px-6 sm:px-10 border-b border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-[#0F172A]">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          AnalyticsHub
        </span>

        <nav
          aria-label={lang === 'id' ? 'Ikhtisar modul' : 'Module overview'}
          className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          <button
            type="button"
            onClick={() => setActiveSlide(2)}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors ${
              activeSlide === 2
                ? 'border-[#0F766E] text-slate-900 dark:text-white dark:border-teal-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'id' ? 'Statistik' : 'Statistics'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSlide(1)}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors ${
              activeSlide === 1
                ? 'border-[#0F766E] text-slate-900 dark:text-white dark:border-teal-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'id' ? 'Kualitatif' : 'Qualitative'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSlide(3)}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors ${
              activeSlide === 3
                ? 'border-[#0F766E] text-slate-900 dark:text-white dark:border-teal-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'id' ? 'Laporan' : 'Reports'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSlide(4)}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors ${
              activeSlide === 4
                ? 'border-[#0F766E] text-slate-900 dark:text-white dark:border-teal-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'id' ? 'Berkas .nad' : '.nad Format'}
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleLang}
            aria-label={lang === 'id' ? 'Ganti ke Bahasa Inggris' : 'Switch to Indonesian'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleStart}
            className="hidden sm:inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <span>{lang === 'id' ? 'Masuk Workspace' : 'Open Workspace'}</span>
          </button>
        </div>
      </header>

      {/* Main Editorial Split Layout */}
      <main className="flex-1 min-h-0 max-w-[1440px] w-full mx-auto px-6 sm:px-10 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Left Column: Crisp Editorial Copy & Direct Actions */}
        <div className="lg:col-span-5 flex flex-col justify-between py-1 min-h-0">
          <div className="space-y-5">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-[#0F766E] dark:text-teal-400">nothink by nad</span>
              <span aria-hidden="true">·</span>
              <span>{lang === 'id' ? '100% Lokal di Perangkat' : '100% Local on Device'}</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl xl:text-[42px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] [text-wrap:balance]">
              {lang === 'id'
                ? 'Satu ruang kerja tenang untuk seluruh riset Anda.'
                : 'One calm workspace for all your research.'}
            </h1>

            <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
              {lang === 'id'
                ? 'Olah data statistik kuantitatif, lakukan coding wawancara dan PDF kualitatif, petakan jaringan tema, hingga susun naskah laporan penelitian utuh dalam satu berkas .nad.'
                : 'Analyze quantitative datasets, code interview transcripts and PDFs, map conceptual networks, and compile full academic reports inside a single portable .nad file.'}
            </p>

            {/* Primary & Secondary Actions */}
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={handleStart}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg text-sm font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <span>{lang === 'id' ? 'Mulai Sekarang' : 'Start Research'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleOpenNad}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <FolderOpen className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                <span>{lang === 'id' ? 'Buka File .nad' : 'Open .nad File'}</span>
              </button>
            </div>

            <p className="pt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-lg">
              {lang === 'id'
                ? 'Semua data bersifat lokal dan kami tidak menyimpan data Anda. Pastikan Anda memahami penggunaan AI analisis — kami tidak bertanggung jawab apabila data Anda bocor ke layanan AI.'
                : 'All data stays strictly local and we do not store your data. Make sure you understand AI analysis usage — we are not responsible if your data leaks to third-party AI services.'}
            </p>
          </div>

          {/* Clean Hairline-Separated Index (Zero Nested Boxes) */}
          <div className="mt-8 pt-5 border-t border-stone-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="font-mono tabular-nums text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                01. {lang === 'id' ? 'Statistik' : 'Statistics'}
              </div>
              <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'id'
                  ? 'Uji T, ANOVA, korelasi, regresi & sintaks R/Stata.'
                  : 'T-tests, ANOVA, regression & R/Stata syntax.'}
              </p>
            </div>
            <div>
              <div className="font-mono tabular-nums text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                02. {lang === 'id' ? 'Kualitatif' : 'Qualitative'}
              </div>
              <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'id'
                  ? 'Coding transkrip, PDF, matriks & network konsep.'
                  : 'Transcript & PDF coding, matrices & networks.'}
              </p>
            </div>
            <div>
              <div className="font-mono tabular-nums text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                03. {lang === 'id' ? 'Laporan .nad' : 'Reports .nad'}
              </div>
              <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'id'
                  ? 'Draft naskah APA, ekspor DOCX & enkripsi lokal.'
                  : 'APA manuscript builder, DOCX export & AES lock.'}
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Rotating 5-Scene Editorial Photo Stage */}
        <div
          className="lg:col-span-7 relative rounded-xl overflow-hidden border border-stone-200 dark:border-slate-800 bg-stone-100 dark:bg-slate-900 min-h-[280px] sm:min-h-[360px] lg:min-h-0 lg:h-full"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
        >
          <AnimatePresence mode="sync">
            <motion.div
              key={currentSlide.src}
              initial={{ opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-0"
            >
              {!failedSlides[activeSlide] ? (
                <img
                  src={currentSlide.src}
                  alt={lang === 'id' ? currentSlide.altId : currentSlide.altEn}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedSlides((prev) => ({ ...prev, [activeSlide]: true }))
                  }
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-stone-200 via-stone-100 to-teal-50 dark:from-slate-800 dark:via-slate-900 dark:to-teal-950 p-8 text-center">
                  <Layers className="w-10 h-10 text-[#0F766E] dark:text-teal-400 mb-3" />
                  <p className="font-display text-base font-semibold text-slate-800 dark:text-slate-100">
                    {lang === 'id' ? currentSlide.titleId : currentSlide.titleEn}
                  </p>
                </div>
              )}
              <div
                className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent"
                aria-hidden="true"
              />
            </motion.div>
          </AnimatePresence>

          {/* Bottom Scrim Info & Interactive Scene Switcher */}
          <div className="absolute inset-x-0 bottom-0 z-10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-white">
            <div className="space-y-1 max-w-md">
              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-teal-200">
                <span>
                  {String(activeSlide + 1).padStart(2, '0')} /{' '}
                  {String(GALLERY_SLIDES.length).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-sans font-medium">
                  {lang === 'id' ? currentSlide.trackId : currentSlide.trackEn}
                </span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold leading-snug">
                {lang === 'id' ? currentSlide.titleId : currentSlide.titleEn}
              </h2>
              <p className="text-xs text-slate-200/90 leading-relaxed">
                {lang === 'id' ? currentSlide.captionId : currentSlide.captionEn}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 mr-1" role="tablist" aria-label="Pilih foto suasana riset">
                {GALLERY_SLIDES.map((slide, idx) => {
                  const isActive = idx === activeSlide;
                  return (
                    <button
                      key={slide.src}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={lang === 'id' ? slide.trackId : slide.trackEn}
                      onClick={() => setActiveSlide(idx)}
                      className={`h-7 px-2 rounded-md font-mono text-[11px] tabular-nums transition-colors ${
                        isActive
                          ? 'bg-white text-slate-900 font-semibold'
                          : 'bg-slate-950/55 text-white/80 hover:bg-slate-950/80 border border-white/20'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={goPrev}
                aria-label={lang === 'id' ? 'Foto sebelumnya' : 'Previous scene'}
                className="p-1.5 rounded-md bg-slate-950/55 hover:bg-slate-950/80 border border-white/20 text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label={lang === 'id' ? 'Foto berikutnya' : 'Next scene'}
                className="p-1.5 rounded-md bg-slate-950/55 hover:bg-slate-950/80 border border-white/20 text-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="h-10 shrink-0 px-6 sm:px-10 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>AnalyticsHub · nothink by nad</span>
        <span>
          {lang === 'id' ? 'Penyimpanan Lokal IndexedDB · Format .nad' : 'Local IndexedDB Storage · .nad Format'}
        </span>
      </footer>
    </div>
  );
};
