import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  Moon,
  Sun,
} from 'lucide-react';
import { Language, ThemeMode, UserProfile } from '../types/project';
import { signInLocalGuest } from '../db/localDb';
import { DeveloperSupportLink } from './Common/DeveloperSupportLink';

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
  labelId: string;
  labelEn: string;
}

const GALLERY_SLIDES: GallerySlide[] = [
  {
    src: '/src/assets/images/indo_research_studio_1796217932493.jpg',
    altId: 'Studio riset peneliti dengan buku dan catatan analitik',
    altEn: 'Research studio desk with books and analytical notes',
    labelId: 'Studio Riset Terpadu',
    labelEn: 'Unified Research Studio',
  },
  {
    src: '/src/assets/images/research_interview_cafe_1796354502370.jpg',
    altId: 'Dua peneliti berdiskusi menelaah transkrip wawancara lapangan',
    altEn: 'Two researchers reviewing field interview transcripts',
    labelId: 'Wawancara & Transkrip',
    labelEn: 'Interviews & Transcripts',
  },
  {
    src: '/src/assets/images/research_data_workspace_1796354502450.jpg',
    altId: 'Meja kerja analisis statistik dengan grafik dan manuskrip riset',
    altEn: 'Statistical analysis desk with charts and research manuscript',
    labelId: 'Statistik & Pemodelan',
    labelEn: 'Statistics & Modeling',
  },
  {
    src: '/src/assets/images/research_library_archive_1796354502517.jpg',
    altId: 'Ruang baca arsip perpustakaan riset akademik yang tenang',
    altEn: 'Quiet sunlit academic research library reading room',
    labelId: 'Arsip & Manuskrip',
    labelEn: 'Archives & Manuscripts',
  },
  {
    src: '/src/assets/images/indo_fieldwork_desk_1796217932920.jpg',
    altId: 'Meja catatan riset lapangan dengan buku dan perangkat kerja',
    altEn: 'Fieldwork research desk with notebooks and field notes',
    labelId: 'Catatan Lapangan .nad',
    labelEn: 'Field Notes .nad',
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
    <div
      className="relative min-h-screen h-screen w-full overflow-hidden flex flex-col justify-between bg-slate-950 text-white select-none"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Full-Bleed Rotating Photography Canvas */}
      <div className="absolute inset-0">
        <AnimatePresence mode="sync">
          <motion.div
            key={currentSlide.src}
            initial={{ opacity: 0, scale: 1.03 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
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
              <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-teal-950" />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Measured Top & Bottom Editorial Scrims */}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-slate-950/45 pointer-events-none"
          aria-hidden="true"
        />
      </div>

      {/* Minimal Top Bar Directly Over Full-Bleed Photo */}
      <header className="relative z-10 h-16 shrink-0 flex items-center justify-between gap-8 px-6 sm:px-10 lg:px-14">
        <div className="flex items-baseline gap-2.5 whitespace-nowrap shrink-0">
          <span className="font-display text-lg font-bold tracking-tight text-white">
            AnalyticsHub
          </span>
          <span className="text-xs text-white/70 font-medium">nothing. by nad</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <DeveloperSupportLink lang={lang} variant="welcome" />
          <button
            type="button"
            onClick={onToggleLang}
            aria-label={lang === 'id' ? 'Ganti ke Bahasa Inggris' : 'Switch to Indonesian'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white border border-white/25 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="p-2 rounded-lg text-white border border-white/25 hover:bg-white/10 transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Bottom Editorial Anchor (Unboxed Typography Over Photo) */}
      <main className="relative z-10 px-6 sm:px-10 lg:px-14 pb-8 sm:pb-10 pt-12 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-xl space-y-4 select-text"
        >
          <p className="text-xs font-medium text-teal-200 tracking-wide">
            {lang === 'id'
              ? 'nothing. by nad · 100% Lokal di Perangkat'
              : 'nothing. by nad · 100% Local on Device'}
          </p>

          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.08] [text-wrap:balance]">
            {lang === 'id'
              ? 'Ruang kerja tenang untuk seluruh riset Anda.'
              : 'A calm workspace for all your research.'}
          </h1>

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              disabled={busy}
              whileHover={{ y: -2, scale: 1.015 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              onClick={handleStart}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg text-sm font-semibold bg-white text-slate-950 hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <span>{lang === 'id' ? 'Mulai Sekarang' : 'Enter Workspace'}</span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>

            <motion.button
              type="button"
              disabled={busy}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              onClick={handleOpenNad}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-medium text-white border border-white/35 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <FolderOpen className="w-4 h-4" />
              <span>{lang === 'id' ? 'Buka File .nad' : 'Open .nad File'}</span>
            </motion.button>
          </div>

          <p className="pt-1 text-xs text-white/75 leading-relaxed max-w-lg">
            {lang === 'id'
              ? 'Semua data bersifat lokal dan kami tidak menyimpan data Anda. Pastikan pemahaman Anda dalam penggunaan AI analisis — kami tidak bertanggung jawab apabila data Anda bocor ke layanan AI.'
              : 'All data stays strictly local and we do not store your data. Ensure you understand the risks of AI analysis — we are not responsible if your data leaks to third-party AI services.'}
          </p>
        </motion.div>

        {/* Minimal Photo Scene Switcher */}
        <div className="flex flex-col sm:items-end gap-2.5 shrink-0">
          <div className="flex items-center gap-2 text-xs text-white/85">
            <span className="font-mono tabular-nums text-white/65">
              {String(activeSlide + 1).padStart(2, '0')} / {String(GALLERY_SLIDES.length).padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span className="font-medium">
              {lang === 'id' ? currentSlide.labelId : currentSlide.labelEn}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 mr-1" role="tablist" aria-label="Pilih foto latar">
              {GALLERY_SLIDES.map((slide, idx) => {
                const isActive = idx === activeSlide;
                return (
                  <button
                    key={slide.src}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={lang === 'id' ? slide.labelId : slide.labelEn}
                    onClick={() => setActiveSlide(idx)}
                    className={`h-7 px-2.5 rounded-md font-mono text-[11px] tabular-nums transition-colors ${
                      isActive
                        ? 'bg-white text-slate-950 font-semibold'
                        : 'text-white/75 border border-white/25 hover:bg-white/10'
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
              aria-label={lang === 'id' ? 'Foto sebelumnya' : 'Previous photo'}
              className="p-1.5 rounded-md border border-white/25 text-white hover:bg-white/10 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label={lang === 'id' ? 'Foto berikutnya' : 'Next photo'}
              className="p-1.5 rounded-md border border-white/25 text-white hover:bg-white/10 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
