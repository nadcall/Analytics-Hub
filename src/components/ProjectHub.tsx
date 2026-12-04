import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FolderOpen,
  ArchiveRestore,
  Trash2,
  Lock,
  ShieldCheck,
  Sun,
  Moon,
  Globe,
  LogOut,
  X,
  BarChart3,
  MessageSquareQuote,
  Layers,
  ArrowUpRight,
} from 'lucide-react';
import {
  Language,
  ProjectSummary,
  ProjectType,
  ThemeMode,
  UserProfile,
} from '../types/project';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  lang: Language;
  theme: ThemeMode;
  user: UserProfile;
  recentProjects: ProjectSummary[];
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
  onCreateNewProject: (name: string, description: string, projectType: ProjectType) => void;
  onOpenRecentProject: (projectId: string) => void;
  onDeleteRecentProject: (projectId: string) => void;
  onOpenNadFile: () => void;
  onRestoreZip: () => void;
  onOpenPrivacyModal: () => void;
}

const cardSpring = { type: 'spring' as const, stiffness: 320, damping: 26 };

export const ProjectHub: React.FC<Props> = ({
  lang,
  theme,
  user,
  recentProjects,
  onToggleLang,
  onToggleTheme,
  onSignOut,
  onCreateNewProject,
  onOpenRecentProject,
  onDeleteRecentProject,
  onOpenNadFile,
  onRestoreZip,
  onOpenPrivacyModal,
}) => {
  const [showNewModal, setShowNewModal] = useState(false);
  const [newProjectType, setNewProjectType] = useState<ProjectType>('quantitative');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);

  const openCreateModalWithType = (pt: ProjectType) => {
    setNewProjectType(pt);
    setNameError(null);
    setShowNewModal(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setNameError(lang === 'id' ? 'Nama proyek tidak boleh kosong.' : 'Project name is required.');
      return;
    }
    onCreateNewProject(newName.trim(), newDesc.trim(), newProjectType);
    setShowNewModal(false);
    setNewName('');
    setNewDesc('');
    setNameError(null);
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-US', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const typeLabel = (pt: ProjectType) => {
    if (pt === 'qualitative') return lang === 'id' ? 'Kualitatif' : 'Qualitative';
    if (pt === 'mixed') return lang === 'id' ? 'Campuran' : 'Mixed';
    return lang === 'id' ? 'Kuantitatif' : 'Quantitative';
  };

  return (
    <div className="relative min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Full-Clarity Indonesian Studio Backdrop (Non-Transparent) */}
      <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
        <img
          src="/src/assets/images/indo_research_studio_1796217932493.jpg"
          alt=""
          className="w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-slate-950/20 dark:bg-slate-950/50"
          aria-hidden="true"
        />
      </div>

      {/* Crisp Top Bar */}
      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative z-10 h-14 shrink-0 flex items-center justify-between gap-4 px-6 border-b border-stone-200/80 dark:border-slate-800/80 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md"
      >
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="AnalyticsHub" className="w-7 h-7 rounded-lg" />
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
            {t(lang, 'brandName')}
          </span>
          <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {t(lang, 'brandSub')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton lang={lang} compact />

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={onOpenPrivacyModal}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0F766E] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t(lang, 'localBadge')}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={onToggleLang}
            aria-label={lang === 'id' ? 'Ganti bahasa ke English' : 'Switch language to Indonesian'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={onSignOut}
            aria-label={lang === 'id' ? 'Kembali ke Halaman Awal' : 'Back to Welcome'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{lang === 'id' ? 'Beranda' : 'Home'}</span>
          </motion.button>
        </div>
      </motion.header>

      {/* Single-Screen Main Menu (Fits 100vh on Desktop without scrolling) */}
      <main className="relative z-10 flex-1 min-h-0 w-full max-w-5xl mx-auto px-6 py-5 flex flex-col justify-center gap-5">
        {/* Clean Greeting + Title on Readable Surface */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={cardSpring}
          className="rounded-2xl bg-[#FBFBF9]/95 dark:bg-slate-900/92 backdrop-blur-md border border-white/70 dark:border-slate-700/80 px-5 py-4 shadow-lg flex flex-col sm:flex-row sm:items-end justify-between gap-2"
        >
          <div>
            <p className="text-xs font-semibold text-[#0F766E] dark:text-teal-400">
              {t(lang, 'hubGreeting')}, {user.name}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-0.5 text-slate-900 dark:text-white [text-wrap:balance]">
              {lang === 'id' ? 'Pilih Ruang Riset Anda' : 'Choose Your Research Space'}
            </h1>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm">
            {t(lang, 'hubSubtitle')}
          </p>
        </motion.div>

        {/* Primary 3 Research Modes (Clean & Minimal) */}
        <section aria-label="Pilih pendekatan riset" className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
          <motion.button
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...cardSpring, delay: 0.05 }}
            whileHover={{ y: -4, scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            type="button"
            onClick={() => openCreateModalWithType('quantitative')}
            className="group text-left p-5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors flex flex-col justify-between min-h-[142px] shadow-lg"
          >
            <div className="flex items-center justify-between w-full">
              <BarChart3 className="w-6 h-6" />
              <ArrowUpRight className="w-4 h-4 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="mt-4">
              <div className="font-display font-bold text-base">
                {lang === 'id' ? 'Riset Kuantitatif' : 'Quantitative'}
              </div>
              <div className="text-xs text-teal-100/90 mt-1">
                {lang === 'id'
                  ? 'Hanya menu data angka, uji T/F, korelasi & regresi'
                  : 'Numeric dataset, tests, correlation & regression'}
              </div>
            </div>
          </motion.button>

          <motion.button
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...cardSpring, delay: 0.1 }}
            whileHover={{ y: -4, scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            type="button"
            onClick={() => openCreateModalWithType('qualitative')}
            className="group text-left p-5 rounded-xl bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md border border-white/80 dark:border-slate-700 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex flex-col justify-between min-h-[142px] shadow-lg"
          >
            <div className="flex items-center justify-between w-full">
              <MessageSquareQuote className="w-6 h-6 text-[#F59E0B]" />
              <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F766E] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
            </div>
            <div className="mt-4">
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {lang === 'id' ? 'Kualitatif & Wawancara' : 'Qualitative & Interviews'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {lang === 'id'
                  ? 'Fokus penuh di transkrip, PDF, coding, network & laporan'
                  : 'Focused on transcripts, PDF, coding, network & report'}
              </div>
            </div>
          </motion.button>

          <motion.button
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...cardSpring, delay: 0.15 }}
            whileHover={{ y: -4, scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            type="button"
            onClick={() => openCreateModalWithType('mixed')}
            className="group text-left p-5 rounded-xl bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md border border-white/80 dark:border-slate-700 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex flex-col justify-between min-h-[142px] shadow-lg"
          >
            <div className="flex items-center justify-between w-full">
              <Layers className="w-6 h-6 text-[#0F766E] dark:text-teal-400" />
              <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F766E] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
            </div>
            <div className="mt-4">
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {lang === 'id' ? 'Mixed Methods' : 'Mixed Methods'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {lang === 'id'
                  ? 'Gabungkan data kuantitatif & wawancara dalam satu proyek'
                  : 'Combine datasets & interviews in one .nad'}
              </div>
            </div>
          </motion.button>
        </section>

        {/* Bottom Compact Row: Recent Projects OR Guided Starter (Left) + Open Local File (Right) */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...cardSpring, delay: 0.2 }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0"
        >
          {/* Recent Projects / Rich Indonesian Fieldwork Preview */}
          <section className="lg:col-span-7 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-xs font-bold px-2.5 py-1 rounded-md bg-slate-950/65 text-white backdrop-blur-xs">
                {recentProjects.length === 0
                  ? lang === 'id'
                    ? 'Panduan Cepat Memulai'
                    : 'Quick Start Guide'
                  : t(lang, 'recentProjects')}
              </h2>
              {recentProjects.length > 0 && (
                <span className="text-xs font-mono tabular-nums px-2 py-0.5 rounded-md bg-slate-950/65 text-white/90 backdrop-blur-xs">
                  {recentProjects.length} {lang === 'id' ? 'proyek' : 'projects'}
                </span>
              )}
            </div>

            {recentProjects.length === 0 ? (
              <div className="flex-1 rounded-xl border border-white/80 dark:border-slate-800 bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md overflow-hidden flex flex-col sm:flex-row shadow-lg">
                <div className="sm:w-44 h-32 sm:h-auto shrink-0 relative overflow-hidden">
                  <img
                    src="/src/assets/images/indo_fieldwork_desk_1796217932920.jpg"
                    alt="Meja catatan riset lapangan Indonesia"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 flex flex-col justify-between gap-2 text-xs">
                  <div>
                    <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      {lang === 'id'
                        ? 'Baru pertama kali? Pilih satu jalur di atas'
                        : 'New here? Pick one track above'}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {lang === 'id'
                        ? 'Setiap ruang kerja otomatis disesuaikan agar tidak membingungkan: pilih Kualitatif jika fokus wawancara & PDF, atau Kuantitatif untuk kuesioner & statistik.'
                        : 'Each workspace adapts cleanly to your method so you only see the tools you need.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                    <span>1. Pilih pendekatan</span>
                    <span aria-hidden="true">·</span>
                    <span>2. Impor file / tulis catatan</span>
                    <span aria-hidden="true">·</span>
                    <span>3. Simpan 1 file .nad</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-h-[195px] overflow-y-auto divide-y divide-stone-200 dark:divide-slate-800 rounded-xl border border-white/80 dark:border-slate-800 bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg">
                {recentProjects.map((proj, idx) => (
                  <motion.div
                    key={proj.projectId}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.2) }}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {proj.name}
                        </h3>
                        {proj.encrypted && (
                          <Lock
                            className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0"
                            aria-label="Terenkripsi"
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                        {typeLabel(proj.projectType)} · {proj.rowCount} {t(lang, 'rowsLabel')} ·{' '}
                        {proj.docCount} {t(lang, 'docsLabel')} · {formatDate(proj.updatedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => onOpenRecentProject(proj.projectId)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                      >
                        {t(lang, 'openBtn')}
                      </motion.button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecentProject(proj.projectId)}
                        aria-label={`${t(lang, 'deleteBtn')} ${proj.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </section>

          {/* Open Local .nad / .zip */}
          <section className="lg:col-span-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-center">
              <h2 className="font-display text-xs font-bold px-2.5 py-1 rounded-md bg-slate-950/65 text-white backdrop-blur-xs">
                {lang === 'id' ? 'Muat dari Perangkat' : 'Load from Local Disk'}
              </h2>
            </div>

            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              onClick={onOpenNadFile}
              className="flex-1 text-left px-4 py-3.5 rounded-xl bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md border border-white/80 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex items-center justify-between gap-3 shadow-lg"
            >
              <div className="flex items-center gap-3 min-w-0">
                <FolderOpen className="w-5 h-5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <div>
                  <div className="font-display font-semibold text-sm">{t(lang, 'openNad')}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'id' ? 'Buka file proyek .nad dari PC' : 'Open .nad project file'}
                  </div>
                </div>
              </div>
              <img src="/nad-file-icon.svg" alt="" className="w-5 h-6 shrink-0" />
            </motion.button>

            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              onClick={onRestoreZip}
              className="flex-1 text-left px-4 py-3.5 rounded-xl bg-[#FBFBF9]/95 dark:bg-slate-900/95 backdrop-blur-md border border-white/80 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex items-center gap-3 shadow-lg"
            >
              <ArchiveRestore className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />
              <div>
                <div className="font-display font-semibold text-sm">{t(lang, 'restoreZip')}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id' ? 'Pulihkan arsip backup .zip' : 'Restore plain .zip backup'}
                </div>
              </div>
            </motion.button>
          </section>
        </motion.div>
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="relative z-10 h-10 shrink-0 px-6 border-t border-stone-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
        <span>AnalyticsHub · nothing. by nad</span>
        <span>{t(lang, 'localBadge')} · .nad</span>
      </footer>

      {/* New Project Modal with Spring Entrance */}
      <AnimatePresence>
        {showNewModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={cardSpring}
              role="dialog"
              aria-modal="true"
              aria-labelledby="new-proj-title"
              className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 id="new-proj-title" className="font-display text-base font-bold">
                  {t(lang, 'newProject')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  aria-label="Tutup dialog proyek baru"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'id' ? 'Jenis Penelitian' : 'Research Approach'}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'quantitative', label: lang === 'id' ? 'Kuantitatif' : 'Quant' },
                        { id: 'qualitative', label: lang === 'id' ? 'Kualitatif' : 'Qual' },
                        { id: 'mixed', label: lang === 'id' ? 'Campuran' : 'Mixed' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewProjectType(opt.id)}
                        className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                          newProjectType === opt.id
                            ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300'
                            : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-proj-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {lang === 'id' ? 'Nama Proyek Riset' : 'Project Name'}
                  </label>
                  <input
                    id="new-proj-name"
                    type="text"
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={
                      newProjectType === 'qualitative'
                        ? 'Contoh: Studi Layanan Kesehatan Desa'
                        : 'Contoh: Pengaruh Motivasi Belajar 2026'
                    }
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-proj-desc"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {lang === 'id' ? 'Deskripsi Singkat (Opsional)' : 'Short Description (Optional)'}
                  </label>
                  <textarea
                    id="new-proj-desc"
                    rows={2}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder={lang === 'id' ? 'Tujuan penelitian...' : 'Study objective...'}
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>
                {nameError && (
                  <div className="text-xs text-red-600 dark:text-red-400 font-medium">{nameError}</div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    {lang === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                  >
                    {lang === 'id' ? 'Buka Ruang Riset' : 'Create & Open'}
                  </motion.button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
