import React, { useState } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import { Language } from '../types/project';

interface Props {
  lang: Language;
  mode: 'decrypt' | 'set_password';
  projectName: string;
  isOpen: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (password: string) => void;
}

export const NadPasswordModal: React.FC<Props> = ({
  lang,
  mode,
  projectName,
  isOpen,
  error,
  onCancel,
  onConfirm,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localErr, setLocalErr] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalErr(null);

    if (mode === 'decrypt') {
      if (!password) {
        setLocalErr(lang === 'id' ? 'Masukkan kata sandi file .nad.' : 'Enter .nad password.');
        return;
      }
      onConfirm(password);
      return;
    }

    if (password && password.length < 4) {
      setLocalErr(
        lang === 'id'
          ? 'Kata sandi minimal 4 karakter (atau kosongkan untuk menonaktifkan enkripsi).'
          : 'Password must be at least 4 characters (or leave empty to remove encryption).'
      );
      return;
    }
    if (password !== confirmPassword) {
      setLocalErr(
        lang === 'id' ? 'Konfirmasi kata sandi tidak cocok.' : 'Passwords do not match.'
      );
      return;
    }
    onConfirm(password);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            {mode === 'decrypt' ? (
              <Unlock className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            ) : (
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            )}
            <h3 className="font-display text-base font-bold">
              {mode === 'decrypt'
                ? lang === 'id'
                  ? 'Buka File .nad Terenkripsi'
                  : 'Unlock Encrypted .nad File'
                : lang === 'id'
                  ? 'Enkripsi Proyek .nad (AES-GCM)'
                  : 'Encrypt .nad Project (AES-GCM)'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={lang === 'id' ? 'Tutup dialog kata sandi' : 'Close password dialog'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          {projectName}
          {mode === 'set_password' &&
            (lang === 'id'
              ? ' — Kata sandi mengenkripsi seluruh isi .nad secara lokal di perangkat Anda. Kosongkan untuk menghapus sandi.'
              : ' — Password encrypts the entire .nad archive locally. Leave blank to remove encryption.')}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {lang === 'id' ? 'Kata Sandi' : 'Password'}
            </label>
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {mode === 'set_password' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'id' ? 'Konfirmasi Kata Sandi' : 'Confirm Password'}
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          )}

          {(localErr || error) && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {localErr || error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
            >
              {lang === 'id' ? 'Batal' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
            >
              {mode === 'decrypt'
                ? lang === 'id'
                  ? 'Buka Proyek'
                  : 'Unlock'
                : lang === 'id'
                  ? 'Simpan Pengaturan'
                  : 'Apply'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
