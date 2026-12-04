import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  FileText,
  FolderOpen,
  Globe,
  MessageSquareQuote,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Language, ThemeMode, UserProfile } from '../types/project';
import { t } from '../i18n/translations';
import { signInLocalGuest } from '../db/localDb';

interface Props {
  lang: Language;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onStart: (user: UserProfile) => void;
  onOpenNadDirect: (user: UserProfile) => void;
}

const spring = { type: 'spring' as const, stiffness: 280, damping: 26 };

export const WelcomeScreen: React.FC<Props> = ({
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onStart,
  onOpenNadDirect,
}) => {
  const [busy, setBusy] = useState(false);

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

  return (
    <div className="relative min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Full-bleed Vivid Indonesian Studio Backdrop Image (Non-Transparent) */}
      <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
        <motion.img
          initial={{ scale: 1.03, opacity: 1 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          src="/src/assets/images/indo_research_studio_1796217932493.jpg"
          alt="Suasana ruang riset peneliti Indonesia"
          className="w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/35 via-slate-950/10 to-transparent dark:from-slate-950/55 dark:via-slate-950/25 dark:to-slate-950/15"
          aria-hidden="true"
        />
      </div>

      {/* Crisp Top Bar */}
      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative z-10 h-14 shrink-0 flex items-center justify-between px-6 sm:px-10 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-stone-200/70 dark:border-slate-800/70"
      >
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="AnalyticsHub" className="w-7 h-7 rounded-lg shadow-xs" />
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
            {t(lang, 'brandName')}
          </span>
          <span className="text-stone-400 dark:text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {t(lang, 'brandSub')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={onToggleLang}
            aria-label={lang === 'id' ? 'Ganti ke Bahasa Inggris' : 'Switch to Indonesian'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </motion.button>
        </div>
      </motion.header>

      {/* Main Full-Screen Hero on Crisp Tactile Card over Clear Photo */}
      <main className="relative z-10 flex-1 min-h-0 flex items-center px-6 sm:px-10 lg:px-14">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring}
          className="w-full max-w-xl rounded-2xl bg-[#FBFBF9]/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-white/80 dark:border-slate-700/80 shadow-2xl p-6 sm:p-8 space-y-5"
        >
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-teal-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{t(lang, 'localBadge')}</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-600 dark:text-slate-300 font-normal">
              {lang === 'id'
                ? 'Semua data riset tersimpan aman di perangkat Anda'
                : 'All research data stays privately on your device'}
            </span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.15] [text-wrap:balance]">
            {lang === 'id'
              ? 'Satu ruang kerja untuk seluruh riset Anda.'
              : 'One calm workspace for all your research.'}
          </h1>

          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {lang === 'id'
              ? 'AnalyticsHub membantu Anda mengolah data statistik kuantitatif, menganalisis transkrip wawancara & PDF kualitatif, memetakan jaringan tema, hingga menyusun naskah laporan penelitian utuh dalam satu file .nad.'
              : 'AnalyticsHub brings quantitative statistics, qualitative interview & PDF coding, conceptual network mapping, and full academic manuscript writing together inside one portable .nad file.'}
          </p>

          {/* 3 Clean Feature Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1 text-xs">
            <div className="flex items-start gap-2">
              <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Statistik Lengkap' : 'Full Statistics'}
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {lang === 'id' ? 'Uji T, F, korelasi & regresi' : 'T-test, ANOVA & regression'}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <MessageSquareQuote className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Kualitatif & PDF' : 'Qualitative & PDF'}
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {lang === 'id' ? 'Coding, word cloud & network' : 'Coding, word cloud & network'}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <FileText className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Laporan Penelitian' : 'Research Report'}
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {lang === 'id' ? 'Susun naskah & ekspor DOCX' : 'Draft manuscripts & DOCX'}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Action: Start Button (Zero Login Friction) */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <motion.button
              whileHover={{ y: -2, scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={busy}
              onClick={handleStart}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl text-sm font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white shadow-md transition-colors disabled:opacity-60"
            >
              <span>{lang === 'id' ? 'Mulai Sekarang' : 'Start Research'}</span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>

            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={busy}
              onClick={handleOpenNad}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 transition-colors"
            >
              <FolderOpen className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
              <span>{lang === 'id' ? 'Buka File .nad' : 'Open .nad File'}</span>
            </motion.button>
          </div>
        </motion.div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 h-10 shrink-0 px-6 sm:px-10 flex items-center justify-between text-[11px] text-white/95 drop-shadow-xs">
        <span className="px-2.5 py-1 rounded-md bg-slate-950/55 backdrop-blur-xs">
          AnalyticsHub · nothing. by nad
        </span>
        <span className="px-2.5 py-1 rounded-md bg-slate-950/55 backdrop-blur-xs">
          {t(lang, 'localBadge')} · .nad
        </span>
      </footer>
    </div>
  );
};
