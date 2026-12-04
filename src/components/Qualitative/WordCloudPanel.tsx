import React, { useMemo, useState } from 'react';
import { Download, LayoutGrid, Search, Table2 } from 'lucide-react';
import { Language, QualitativeWorkspaceData } from '../../types/project';
import { computeWordStats, packWordCloudLayout } from '../../utils/qualitativeUtils';
import { triggerBlobDownload } from '../../utils/fileSystem';

interface Props {
  lang: Language;
  qualitative: QualitativeWorkspaceData;
  onSelectWord: (word: string) => void;
}

const CLOUD_FILL_CLASSES = [
  'fill-[#0F766E] dark:fill-teal-300',
  'fill-[#B45309] dark:fill-amber-300',
  'fill-[#1D4ED8] dark:fill-sky-300',
  'fill-[#047857] dark:fill-emerald-300',
  'fill-[#7C3AED] dark:fill-violet-300',
  'fill-[#BE185D] dark:fill-rose-300',
  'fill-[#334155] dark:fill-slate-300',
];

const CANVAS_W = 640;
const CANVAS_H = 460;

export const WordCloudPanel: React.FC<Props> = ({ lang, qualitative, onSelectWord }) => {
  const [viewMode, setViewMode] = useState<'cloud' | 'table'>('cloud');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [filterStopwords, setFilterStopwords] = useState(true);
  const [minLength, setMinLength] = useState(3);
  const [wordFilter, setWordFilter] = useState('');
  const [hoveredWord, setHoveredWord] = useState<{
    word: string;
    count: number;
    percentage: number;
  } | null>(null);

  const stats = useMemo(
    () =>
      computeWordStats(qualitative, 120, {
        filterStopwords,
        minLength,
        documentId: selectedDocId || undefined,
      }),
    [qualitative, filterStopwords, minLength, selectedDocId]
  );

  const packedNodes = useMemo(
    () => packWordCloudLayout(stats.items, CANVAS_W, CANVAS_H),
    [stats.items]
  );

  const filteredTableRows = useMemo(() => {
    const q = wordFilter.trim().toLowerCase();
    if (!q) return stats.items;
    return stats.items.filter((it) => it.word.includes(q));
  }, [stats.items, wordFilter]);

  const handleExportWordCountCsv = () => {
    const lines = ['Rank,Word,Count,Percentage'];
    stats.items.forEach((it, idx) => {
      lines.push(
        `${idx + 1},"${it.word.replace(/"/g, '""')}",${it.count},${it.percentage.toFixed(2)}`
      );
    });
    triggerBlobDownload(lines.join('\n'), 'word_count_kualitatif.csv', 'text/csv;charset=utf-8;');
  };

  const maxCount = Math.max(1, stats.items[0]?.count ?? 1);

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
      {/* Compact Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Word Cloud & Word Count' : 'Word Cloud & Word Count'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold tabular-nums">{stats.totalTokens}</span> kata ·{' '}
              <span className="font-mono font-semibold tabular-nums">{stats.uniqueTokens}</span> unik
            </p>
          </div>

          <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('cloud')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                viewMode === 'cloud'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Kotak Word Cloud</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
              }`}
            >
              <Table2 className="w-3 h-3" />
              <span>Tabel Word Count</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <select
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            aria-label="Filter dokumen word cloud"
            className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 text-[11px]"
          >
            <option value="">Semua Dokumen ({qualitative.documents.length})</option>
            {qualitative.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>

          <select
            value={minLength}
            onChange={(e) => setMinLength(Number(e.target.value))}
            aria-label="Panjang kata minimal"
            className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 text-[11px]"
          >
            <option value={2}>≥ 2 huruf</option>
            <option value={3}>≥ 3 huruf</option>
            <option value={4}>≥ 4 huruf</option>
          </select>

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-200 dark:border-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={filterStopwords}
              onChange={(e) => setFilterStopwords(e.target.checked)}
              className="accent-[#0F766E]"
            />
            <span>Stopwords</span>
          </label>

          {stats.items.length > 0 && (
            <button
              type="button"
              onClick={handleExportWordCountCsv}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          )}
        </div>
      </div>

      {stats.items.length === 0 ? (
        <div className="h-[420px] flex items-center justify-center rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 p-8 text-center text-xs text-slate-400">
          {lang === 'id'
            ? 'Impor atau buat dokumen wawancara terlebih dahulu untuk melihat Word Cloud dan Word Count.'
            : 'Import or create interview transcripts first.'}
        </div>
      ) : viewMode === 'cloud' ? (
        <div className="relative rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 overflow-hidden">
          {hoveredWord && (
            <div className="absolute top-2.5 right-2.5 z-10 pointer-events-none px-2.5 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-stone-200 dark:border-slate-700 shadow-sm text-[11px] font-mono tabular-nums text-[#0F766E] dark:text-teal-300 font-semibold">
              {hoveredWord.word}: {hoveredWord.count}x ({hoveredWord.percentage.toFixed(1)}%)
            </div>
          )}

          <svg
            data-testid="word-cloud-canvas"
            viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full aspect-[4/3] max-h-[460px] select-none block"
          >
            <defs>
              <pattern id="wcGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle
                  cx="2"
                  cy="2"
                  r="0.85"
                  className="fill-stone-300/45 dark:fill-slate-800/60"
                />
              </pattern>
            </defs>
            <rect width={CANVAS_W} height={CANVAS_H} fill="url(#wcGrid)" />

            {packedNodes.map((node) => {
              const isHovered = hoveredWord?.word === node.word;
              const isDimmed = hoveredWord !== null && !isHovered;
              const fillCls = CLOUD_FILL_CLASSES[node.colorIndex % CLOUD_FILL_CLASSES.length];

              return (
                <g
                  key={node.word}
                  transform={`translate(${node.x}, ${node.y})${node.rotate ? ` rotate(${node.rotate})` : ''}`}
                  onClick={() => onSelectWord(node.word)}
                  onMouseEnter={() =>
                    setHoveredWord({
                      word: node.word,
                      count: node.count,
                      percentage: node.percentage,
                    })
                  }
                  onMouseLeave={() => setHoveredWord(null)}
                  style={{ opacity: isDimmed ? 0.35 : 1 }}
                  className="cursor-pointer transition-opacity duration-150"
                >
                  <title>{`${node.word}: ${node.count} kemunculan (${node.percentage.toFixed(1)}%) — klik untuk cari kutipan`}</title>
                  {isHovered && (
                    <rect
                      x={-(node.rotate === -90 ? node.boxHeight : node.boxWidth) / 2 + 2}
                      y={-(node.rotate === -90 ? node.boxWidth : node.boxHeight) / 2 + 1}
                      width={(node.rotate === -90 ? node.boxHeight : node.boxWidth) - 4}
                      height={(node.rotate === -90 ? node.boxWidth : node.boxHeight) - 2}
                      rx="5"
                      className="fill-teal-500/10 stroke-[#0F766E]/40 dark:stroke-teal-400/40"
                      strokeWidth="1"
                    />
                  )}
                  <text
                    x="0"
                    y="0"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={node.fontSize}
                    fontWeight={node.fontWeight}
                    className={`font-display ${fillCls}`}
                  >
                    {node.word}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="h-[460px] flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {filteredTableRows.length} kata terdaftar · Klik baris untuk mencari kutipan
            </span>
            <div className="relative w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={wordFilter}
                onChange={(e) => setWordFilter(e.target.value)}
                placeholder="Cari kata..."
                className="w-full pl-8 pr-2.5 py-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto border border-stone-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-stone-50 dark:bg-slate-800/95 border-b border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="p-2 text-left w-10">#</th>
                  <th className="p-2 text-left">Kata</th>
                  <th className="p-2 text-right">Jumlah</th>
                  <th className="p-2 text-right w-16">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                {filteredTableRows.map((row, idx) => (
                  <tr
                    key={row.word}
                    onClick={() => onSelectWord(row.word)}
                    className="hover:bg-teal-50/50 dark:hover:bg-teal-950/20 cursor-pointer"
                  >
                    <td className="p-2 font-mono tabular-nums text-slate-400">{idx + 1}</td>
                    <td className="p-2 font-medium text-slate-800 dark:text-slate-200">
                      <div>{row.word}</div>
                      <div className="h-1 mt-1 rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#0F766E] rounded-full"
                          style={{ width: `${(row.count / maxCount) * 100}%` }}
                        />
                      </div>
                    </td>
                    <td className="p-2 text-right font-mono font-semibold tabular-nums">
                      {row.count}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-500">
                      {row.percentage.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
