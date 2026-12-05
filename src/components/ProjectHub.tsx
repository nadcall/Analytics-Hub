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
  HelpCircle,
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
  onOpenTutorial: () => void;
}

const modalTransition = { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const };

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
  onOpenTutorial,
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
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Crisp Top Bar (No Glassmorphism or Floating Chips) */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-6 px-6 sm:px-10 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          AnalyticsHub
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} compact />

          <button
            type="button"
            data-testid="btn-hub-tutorial"
            onClick={onOpenTutorial}
            title={lang === 'id' ? 'Mulai Onboarding Interaktif' : 'Start Interactive Onboarding'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
            <span className="hidden sm:inline">Onboarding</span>
          </button>

          <button
            type="button"
            data-tour="hub-privacy"
            onClick={onOpenPrivacyModal}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#0F766E] dark:text-teal-400 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t(lang, 'localBadge')}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            aria-label={lang === 'id' ? 'Ganti bahasa ke English' : 'Switch language to Indonesian'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            aria-label={lang === 'id' ? 'Kembali ke Halaman Awal' : 'Back to Welcome'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{lang === 'id' ? 'Beranda' : 'Home'}</span>
          </button>
        </div>
      </header>

      {/* Main Clean Architectural Hub */}
      <main className="flex-1 min-h-0 w-full max-w-6xl mx-auto px-6 sm:px-10 py-6 lg:py-8 flex flex-col justify-center gap-6">
        {/* Clean Unboxed Greeting Header */}
        <div className="pb-5 border-b border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-[#0F766E] dark:text-teal-400">nothink by nad</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{t(lang, 'hubGreeting')}, {user.name}</span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-1 text-slate-900 dark:text-white [text-wrap:balance]">
              {lang === 'id' ? 'Pilih Ruang Riset Anda' : 'Choose Your Research Space'}
            </h1>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm leading-relaxed">
            {t(lang, 'hubSubtitle')}
          </p>
        </div>

        {/* Primary 3 Research Modes (Single-Elevation Hairline Cards) */}
        <section aria-label="Pilih pendekatan riset" className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
          <button
            type="button"
            data-tour="hub-quant"
            onClick={() => openCreateModalWithType('quantitative')}
            className="group text-left p-5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors flex flex-col justify-between min-h-[144px]"
          >
            <div className="flex items-center justify-between w-full">
              <BarChart3 className="w-5 h-5" />
              <ArrowUpRight className="w-4 h-4 opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="mt-5">
              <div className="font-display font-bold text-base">
                {lang === 'id' ? 'Riset Kuantitatif' : 'Quantitative'}
              </div>
              <div className="text-xs text-teal-100/90 mt-1 leading-relaxed">
                {lang === 'id'
                  ? 'Hanya menu data angka, uji T/F, korelasi & regresi'
                  : 'Numeric dataset, tests, correlation & regression'}
              </div>
            </div>
          </button>

          <button
            type="button"
            data-tour="hub-qual"
            onClick={() => openCreateModalWithType('qualitative')}
            className="group text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex flex-col justify-between min-h-[144px]"
          >
            <div className="flex items-center justify-between w-full">
              <MessageSquareQuote className="w-5 h-5 text-[#D97706]" />
              <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F766E] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="mt-5">
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {lang === 'id' ? 'Kualitatif & Wawancara' : 'Qualitative & Interviews'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {lang === 'id'
                  ? 'Fokus penuh di transkrip, PDF, coding, network & laporan'
                  : 'Focused on transcripts, PDF, coding, network & report'}
              </div>
            </div>
          </button>

          <button
            type="button"
            data-tour="hub-mixed"
            onClick={() => openCreateModalWithType('mixed')}
            className="group text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex flex-col justify-between min-h-[144px]"
          >
            <div className="flex items-center justify-between w-full">
              <Layers className="w-5 h-5 text-[#0F766E] dark:text-teal-400" />
              <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F766E] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="mt-5">
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {lang === 'id' ? 'Mixed Methods' : 'Mixed Methods'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {lang === 'id'
                  ? 'Gabungkan data kuantitatif & wawancara dalam satu proyek'
                  : 'Combine datasets & interviews in one .nad'}
              </div>
            </div>
          </button>
        </section>

        {/* Bottom Row: Recent Projects / Quick Guide + Local Disk Load */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
          <section data-tour="hub-recent" className="lg:col-span-7 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
                {recentProjects.length === 0
                  ? lang === 'id'
                    ? 'Panduan Cepat Memulai'
                    : 'Quick Start Guide'
                  : t(lang, 'recentProjects')}
              </h2>
              {recentProjects.length > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {recentProjects.length} {lang === 'id' ? 'proyek' : 'projects'}
                </span>
              )}
            </div>

            {recentProjects.length === 0 ? (
              <div className="flex-1 rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col sm:flex-row">
                <div className="sm:w-48 h-32 sm:h-auto shrink-0 relative overflow-hidden bg-stone-100 dark:bg-slate-800">
                  <img
                    src="/src/assets/images/indo_fieldwork_desk_1796217932920.jpg"
                    alt="Meja catatan riset lapangan"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex flex-col justify-between gap-3 text-xs">
                  <div>
                    <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      {lang === 'id'
                        ? 'Baru pertama kali? Pilih satu pendekatan di atas'
                        : 'New here? Pick one track above'}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                      {lang === 'id'
                        ? 'Ruang kerja menyesuaikan metode Anda secara otomatis: pilih Kualitatif untuk transkrip & PDF, atau Kuantitatif untuk statistik.'
                        : 'Each workspace adapts cleanly to your method so you only see the tools you need.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 pt-2 border-t border-stone-100 dark:border-slate-800">
                    <span className="text-[#0F766E] dark:text-teal-400 font-semibold">01. Pilih jalur</span>
                    <span aria-hidden="true">·</span>
                    <span>02. Impor berkas</span>
                    <span aria-hidden="true">·</span>
                    <span>03. Simpan ke .nad</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-h-[200px] overflow-y-auto divide-y divide-stone-200 dark:divide-slate-800 rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                {recentProjects.map((proj) => (
                  <div
                    key={proj.projectId}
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
                      <button
                        type="button"
                        onClick={() => onOpenRecentProject(proj.projectId)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
                      >
                        {t(lang, 'openBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecentProject(proj.projectId)}
                        aria-label={`${t(lang, 'deleteBtn')} ${proj.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 flex flex-col justify-between gap-2.5">
            <h2 className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'id' ? 'Muat dari Perangkat' : 'Load from Local Disk'}
            </h2>

            <button
              type="button"
              data-tour="hub-open-nad"
              onClick={onOpenNadFile}
              className="flex-1 text-left px-4 py-3.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex items-center justify-between gap-3"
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
            </button>

            <button
              type="button"
              data-tour="hub-restore-zip"
              onClick={onRestoreZip}
              className="flex-1 text-left px-4 py-3.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 hover:border-[#0F766E] dark:hover:border-teal-500 transition-colors flex items-center gap-3"
            >
              <ArchiveRestore className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />
              <div>
                <div className="font-display font-semibold text-sm">{t(lang, 'restoreZip')}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id' ? 'Pulihkan arsip backup .zip' : 'Restore plain .zip backup'}
                </div>
              </div>
            </button>
          </section>
        </div>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="h-10 shrink-0 px-6 sm:px-10 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>AnalyticsHub · nothink by nad</span>
        <span>{t(lang, 'localBadge')} · .nad</span>
      </footer>

      {/* New Project Modal */}
      <AnimatePresence>
        {showNewModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={modalTransition}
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
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                  >
                    {lang === 'id' ? 'Buka Ruang Riset' : 'Create & Open'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
