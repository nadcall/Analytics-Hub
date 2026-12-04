import React, { useEffect, useState } from 'react';
import { ShieldCheck, HardDrive, Lock, X, CheckCircle2 } from 'lucide-react';
import { getLocalStorageStats } from '../db/localDb';
import { Language } from '../types/project';

interface Props {
  lang: Language;
  isOpen: boolean;
  hasFileHandle: boolean;
  fileName?: string;
  isEncrypted: boolean;
  onClose: () => void;
}

export const LocalPrivacyModal: React.FC<Props> = ({
  lang,
  isOpen,
  hasFileHandle,
  fileName,
  isEncrypted,
  onClose,
}) => {
  const [stats, setStats] = useState<{
    projectCount: number;
    totalBytes: number;
    hasOpfs: boolean;
    hasFileSystemAccess: boolean;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      getLocalStorageStats().then(setStats);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const formatKb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-modal-title"
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0F766E] dark:text-teal-400" />
            <h3 id="privacy-modal-title" className="font-display text-base font-bold">
              {lang === 'id' ? 'Jaminan Privasi 100% Lokal' : '100% Local Privacy Inspector'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'id' ? 'Tutup dialog privasi' : 'Close privacy modal'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {lang === 'id'
            ? 'Tidak ada dataset, variabel, maupun file .nad yang dikirim ke server mana pun. Seluruh penyimpanan dan komputasi berlangsung di perangkat Anda.'
            : 'No datasets, variables, or .nad files are ever transmitted to any server. All storage and computation stay on your device.'}
        </p>

        <div className="mt-5 divide-y divide-stone-200 dark:divide-slate-800 border border-stone-200 dark:border-slate-800 rounded-lg text-xs">
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <HardDrive className="w-3.5 h-3.5" />
              IndexedDB (Dexie)
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {stats ? `${stats.projectCount} proyek · ${formatKb(stats.totalBytes)}` : '...'}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-slate-500 dark:text-slate-400">File System Access API</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {hasFileHandle
                ? `${lang === 'id' ? 'Terhubung' : 'Linked'}: ${fileName}`
                : stats?.hasFileSystemAccess
                  ? lang === 'id'
                    ? 'Didukung browser'
                    : 'Supported'
                  : lang === 'id'
                    ? 'Fallback unduh/unggah'
                    : 'Download/upload fallback'}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5" />
              {lang === 'id' ? 'Enkripsi .nad (AES-GCM)' : '.nad Encryption (AES-GCM)'}
            </span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {isEncrypted
                ? lang === 'id'
                  ? 'Aktif (dilindungi sandi)'
                  : 'Enabled (password protected)'
                : lang === 'id'
                  ? 'Opsional (belum dikunci)'
                  : 'Optional (unlocked)'}
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-slate-500 dark:text-slate-400">
              {lang === 'id' ? 'Transmisi Data Riset ke Cloud' : 'Cloud Data Transmission'}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E] dark:text-teal-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>0 bytes</span>
            </span>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {lang === 'id'
            ? 'Semua data bersifat lokal dan kami tidak menyimpan data Anda. Pastikan pemahaman Anda sebelum memakai fitur AI analisis — kami tidak bertanggung jawab apabila data Anda bocor ke layanan AI saat Anda memicu analisis AI.'
            : 'All data is local and we do not store your data. Please ensure you understand how AI analysis works — we are not responsible if your data leaks to third-party AI services when you trigger AI features.'}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-[#0F766E] py-2 text-sm font-medium text-white hover:bg-[#115E59]"
        >
          {lang === 'id' ? 'Tutup' : 'Close'}
        </button>
      </div>
    </div>
  );
};
