import React, { useId, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound } from 'lucide-react';
import type { AiProvider } from '../../utils/geminiQualitativeSpec';
import { AI_PROVIDER_META } from '../../utils/geminiClient';
import type { Language } from '../../types/project';

interface IconProps {
  provider: AiProvider;
  className?: string;
}

/**
 * Brand SVG marks for Google Gemini, OpenAI, and Anthropic Claude.
 */
export const AiProviderIcon: React.FC<IconProps> = ({ provider, className = 'w-4 h-4' }) => {
  const gradId = useId();

  if (provider === 'gemini') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1A73E8" />
            <stop offset="55%" stopColor="#4E6EF2" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <path
          d="M12 1.75C12.7 7.15 16.85 11.3 22.25 12C16.85 12.7 12.7 16.85 12 22.25C11.3 16.85 7.15 12.7 1.75 12C7.15 11.3 11.3 7.15 12 1.75Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (provider === 'openai') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M20.43 9.95a4.85 4.85 0 0 0-.42-3.98 4.91 4.91 0 0 0-5.28-2.35A4.86 4.86 0 0 0 11.08 2a4.91 4.91 0 0 0-4.68 3.4 4.85 4.85 0 0 0-3.24 2.35 4.91 4.91 0 0 0 .6 5.75 4.85 4.85 0 0 0 .42 3.98 4.91 4.91 0 0 0 5.28 2.35A4.86 4.86 0 0 0 13.11 21.5a4.91 4.91 0 0 0 4.68-3.4 4.85 4.85 0 0 0 3.24-2.35 4.91 4.91 0 0 0-.6-5.8Z"
          stroke="#10A37F"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
        <path
          d="M14.65 7.45 9.35 10.5v4.3m0-7.35 5.3 3.05v4.3M9.35 13.5l5.3 3.05M12 6.05v3.2m0 5.5v3.2M6.8 9.05l2.77 1.6m4.86 2.7 2.77 1.6m0-5.9-2.77 1.6m-4.86 2.7L6.8 15"
          stroke="#10A37F"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <g stroke="#D97757" strokeWidth="2.15" strokeLinecap="round">
        <line x1="12" y1="2.4" x2="12" y2="8.1" />
        <line x1="12" y1="15.9" x2="12" y2="21.6" />
        <line x1="2.4" y1="12" x2="8.1" y2="12" />
        <line x1="15.9" y1="12" x2="21.6" y2="12" />
        <line x1="5.2" y1="5.2" x2="9.2" y2="9.2" />
        <line x1="14.8" y1="14.8" x2="18.8" y2="18.8" />
        <line x1="18.8" y1="5.2" x2="14.8" y2="9.2" />
        <line x1="9.2" y1="14.8" x2="5.2" y2="18.8" />
        <line x1="7.4" y1="3.4" x2="10.2" y2="8.4" />
        <line x1="13.8" y1="15.6" x2="16.6" y2="20.6" />
        <line x1="20.6" y1="7.4" x2="15.6" y2="10.2" />
        <line x1="8.4" y1="13.8" x2="3.4" y2="16.6" />
      </g>
    </svg>
  );
};

interface SelectorProps {
  provider: AiProvider;
  apiKey: string;
  onChangeProvider: (provider: AiProvider) => void;
  onChangeApiKey: (key: string) => void;
  onClose?: () => void;
  compact?: boolean;
  lang?: Language;
}

const PROVIDERS: AiProvider[] = ['gemini', 'openai', 'claude'];

export const AiProviderSelector: React.FC<SelectorProps> = ({
  provider,
  apiKey,
  onChangeProvider,
  onChangeApiKey,
  onClose,
  compact = false,
  lang = 'id',
}) => {
  const [showKey, setShowKey] = useState(false);
  const meta = AI_PROVIDER_META[provider];

  return (
    <div
      data-testid="ai-provider-selector"
      className={`rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/90 dark:bg-slate-900/90 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      } text-xs`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
          <KeyRound className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span>
            {lang === 'id'
              ? 'Pilih Provider & API Key Pribadi (BYOK)'
              : 'Select AI Provider & Personal API Key (BYOK)'}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-[#0F766E] dark:text-teal-400 font-semibold hover:underline"
          >
            {lang === 'id' ? 'Selesai' : 'Done'}
          </button>
        )}
      </div>

      {/* 3 Provider Cards with Brand Icons */}
      <div className="grid grid-cols-3 gap-2">
        {PROVIDERS.map((id) => {
          const item = AI_PROVIDER_META[id];
          const active = provider === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`ai-provider-btn-${id}`}
              onClick={() => onChangeProvider(id)}
              aria-pressed={active}
              className={`relative flex flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-all ${
                active
                  ? 'border-[#0F766E] bg-white dark:bg-slate-950 shadow-xs ring-1 ring-[#0F766E]/30'
                  : 'border-stone-200 dark:border-slate-700 bg-white/60 dark:bg-slate-950/40 hover:bg-white dark:hover:bg-slate-950 opacity-85 hover:opacity-100'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-1">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-stone-100/90 dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 shrink-0">
                  <AiProviderIcon provider={id} className="w-4 h-4" />
                </span>
                {active && (
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#0F766E] text-white shrink-0">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
              <div className="font-bold text-[11px] text-slate-900 dark:text-slate-100 leading-tight">
                {item.shortName}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate w-full">
                {item.modelLabel}
              </div>
            </button>
          );
        })}
      </div>

      {/* API Key Input for active provider */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <AiProviderIcon provider={provider} className="w-3.5 h-3.5 shrink-0" />
            <span>
              API Key {meta.label}
            </span>
          </span>
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-semibold ${
                apiKey.trim()
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {apiKey.trim()
                ? lang === 'id'
                  ? `Kunci pribadi aktif (${apiKey.trim().slice(0, 6)}••••)`
                  : `Personal key active (${apiKey.trim().slice(0, 6)}••••)`
                : lang === 'id'
                  ? `Kosong · pakai server default jika ada (${meta.keyPortalName})`
                  : `Empty · falls back to server default (${meta.keyPortalName})`}
            </span>
            {apiKey.trim() && (
              <button
                type="button"
                onClick={() => onChangeApiKey('')}
                className="text-[10px] font-semibold text-red-600 dark:text-red-400 hover:underline"
              >
                {lang === 'id' ? 'Hapus' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        <div className="relative flex items-center">
          <input
            type={showKey ? 'text' : 'password'}
            data-testid="ai-provider-key-input"
            value={apiKey}
            onChange={(e) => onChangeApiKey(e.target.value)}
            placeholder={`${meta.placeholder} (${lang === 'id' ? 'hanya disimpan di sesi tab ini' : 'session-only'})`}
            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-2.5 pr-8 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
            className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          {lang === 'id'
            ? 'Semua data bersifat lokal. Jika kolom di atas diisi, sistem selalu memakai kuota akun Anda sendiri (menimpa kunci bawaan server) dan hanya menyimpannya di sesi tab browser ini.'
            : 'All data remains local. When filled, your personal key overrides the server default and stays only in this browser tab session.'}
        </p>
      </div>
    </div>
  );
};
