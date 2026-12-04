import React, { useRef, useState } from 'react';
import { Download, Image as ImageIcon } from 'lucide-react';
import { DataRow, Language, SavedAnalysisRecord, VariableMeta } from '../../types/project';
import { isMissingValue } from '../../utils/dataEngine';

interface Props {
  lang: Language;
  analysis: SavedAnalysisRecord;
  rows: DataRow[];
  variables: VariableMeta[];
  config: {
    testType: string;
    depVar: string;
    factorVar: string;
    secondVar: string;
    multiVars: string[];
  };
}

function getNumericValues(rows: DataRow[], variables: VariableMeta[], varName: string): number[] {
  const meta = variables.find((v) => v.name === varName);
  const out: number[] = [];
  for (const r of rows) {
    const val = r[varName];
    if (isMissingValue(val, meta)) continue;
    const n = typeof val === 'number' ? val : Number(val);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

export const StatsCharts: React.FC<Props> = ({ lang, analysis, rows, variables, config }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartTab, setChartTab] = useState<'primary' | 'secondary'>('primary');

  const exportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${analysis.testType}_chart.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 680;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${analysis.testType}_chart.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
        });
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const renderChartContent = () => {
    const W = 640;
    const H = 340;
    const padL = 62;
    const padR = 28;
    const padT = 36;
    const padB = 52;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // 1. EFA / PCA Scree Plot
    if (analysis.testType === 'efa' && analysis.tables[0]) {
      const eigTable = analysis.tables[0].rows;
      const eigs = eigTable.map((r, i) => ({
        idx: i + 1,
        val: Number(r[1]) || 0,
      }));
      const maxVal = Math.max(2, ...eigs.map((e) => e.val));
      const yOf = (v: number) => padT + plotH - (v / maxVal) * plotH;
      const xOf = (i: number) =>
        eigs.length <= 1 ? padL + plotW / 2 : padL + (i / (eigs.length - 1)) * plotW;

      const pathD = eigs
        .map((e, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(e.val).toFixed(1)}`)
        .join(' ');

      return (
        <>
          <text x={padL} y={20} fontSize="13" fontWeight="700" fill="#0F172A">
            Scree Plot (Eigenvalues)
          </text>
          {/* Kaiser line at 1.0 */}
          <line
            x1={padL}
            y1={yOf(1)}
            x2={W - padR}
            y2={yOf(1)}
            stroke="#F59E0B"
            strokeDasharray="5 4"
            strokeWidth="1.5"
          />
          <text x={W - padR - 4} y={yOf(1) - 5} textAnchor="end" fontSize="10" fill="#B45309">
            Kaiser = 1.0
          </text>
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
          <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" />
          <path d={pathD} fill="none" stroke="#0F766E" strokeWidth="2.5" />
          {eigs.map((e, i) => (
            <g key={e.idx}>
              <circle cx={xOf(i)} cy={yOf(e.val)} r="5" fill="#0F766E" stroke="#FFF" strokeWidth="1.5" />
              <text x={xOf(i)} y={yOf(e.val) - 9} textAnchor="middle" fontSize="10" fill="#334155">
                {e.val.toFixed(2)}
              </text>
              <text x={xOf(i)} y={padT + plotH + 18} textAnchor="middle" fontSize="10" fill="#475569">
                F{e.idx}
              </text>
            </g>
          ))}
        </>
      );
    }

    // 2. Group Comparison Boxplot & Means (ANOVA, Independent T-Test, Mann-Whitney, Kruskal-Wallis)
    if (
      ['anova', 'independent_t', 'mann_whitney', 'kruskal'].includes(analysis.testType) &&
      config.depVar &&
      config.factorVar
    ) {
      const depMeta = variables.find((v) => v.name === config.depVar);
      const facMeta = variables.find((v) => v.name === config.factorVar);
      const groups = new Map<string, number[]>();
      for (const r of rows) {
        const dv = r[config.depVar];
        const gv = r[config.factorVar];
        if (isMissingValue(dv, depMeta) || isMissingValue(gv, facMeta)) continue;
        const num = typeof dv === 'number' ? dv : Number(dv);
        if (!Number.isFinite(num)) continue;
        const k = String(gv);
        const arr = groups.get(k) ?? [];
        arr.push(num);
        groups.set(k, arr);
      }
      const keys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
      const allVals = keys.flatMap((k) => groups.get(k)!);
      if (allVals.length > 0 && keys.length > 0) {
        const minV = Math.min(...allVals);
        const maxV = Math.max(...allVals);
        const span = maxV - minV || 1;
        const yMin = minV - span * 0.1;
        const yMax = maxV + span * 0.1;
        const yOf = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
        const colW = plotW / keys.length;

        return (
          <>
            <text x={padL} y={20} fontSize="13" fontWeight="700" fill="#0F172A">
              {chartTab === 'primary'
                ? `Boxplot ${config.depVar} berdasarkan ${config.factorVar}`
                : `Mean ± 95% CI ${config.depVar} per ${config.factorVar}`}
            </text>
            <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
            <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" />
            {[0, 0.25, 0.5, 0.75, 1].map((tFrac) => {
              const val = yMin + tFrac * (yMax - yMin);
              const y = yOf(val);
              return (
                <g key={tFrac}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#F1F5F9" />
                  <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#64748B">
                    {val.toFixed(1)}
                  </text>
                </g>
              );
            })}
            {keys.map((k, idx) => {
              const sorted = [...groups.get(k)!].sort((a, b) => a - b);
              const n = sorted.length;
              const mean = sorted.reduce((a, b) => a + b, 0) / n;
              const sd =
                n > 1 ? Math.sqrt(sorted.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
              const ci = n > 0 ? (1.96 * sd) / Math.sqrt(n) : 0;
              const q1 = sorted[Math.floor(n * 0.25)];
              const med = sorted[Math.floor(n * 0.5)];
              const q3 = sorted[Math.floor(n * 0.75)];
              const cx = padL + colW * idx + colW / 2;
              const boxW = Math.min(44, colW * 0.45);
              const lbl = facMeta?.valueLabels?.[k] ? facMeta.valueLabels[k] : k;

              return (
                <g key={k}>
                  {chartTab === 'primary' ? (
                    <>
                      <line x1={cx} y1={yOf(sorted[0])} x2={cx} y2={yOf(sorted[n - 1])} stroke="#0F766E" strokeWidth="1.5" />
                      <line x1={cx - 10} y1={yOf(sorted[0])} x2={cx + 10} y2={yOf(sorted[0])} stroke="#0F766E" strokeWidth="1.5" />
                      <line x1={cx - 10} y1={yOf(sorted[n - 1])} x2={cx + 10} y2={yOf(sorted[n - 1])} stroke="#0F766E" strokeWidth="1.5" />
                      <rect
                        x={cx - boxW / 2}
                        y={yOf(q3)}
                        width={boxW}
                        height={Math.max(2, yOf(q1) - yOf(q3))}
                        fill="#99F6E4"
                        stroke="#0F766E"
                        strokeWidth="1.8"
                        rx="3"
                      />
                      <line x1={cx - boxW / 2} y1={yOf(med)} x2={cx + boxW / 2} y2={yOf(med)} stroke="#0F172A" strokeWidth="2.2" />
                    </>
                  ) : (
                    <>
                      <rect
                        x={cx - boxW / 2}
                        y={yOf(mean)}
                        width={boxW}
                        height={Math.max(2, padT + plotH - yOf(mean))}
                        fill="#0F766E"
                        opacity="0.82"
                        rx="3"
                      />
                      <line x1={cx} y1={yOf(mean + ci)} x2={cx} y2={yOf(mean - ci)} stroke="#F59E0B" strokeWidth="2.2" />
                      <line x1={cx - 8} y1={yOf(mean + ci)} x2={cx + 8} y2={yOf(mean + ci)} stroke="#F59E0B" strokeWidth="2" />
                      <line x1={cx - 8} y1={yOf(mean - ci)} x2={cx + 8} y2={yOf(mean - ci)} stroke="#F59E0B" strokeWidth="2" />
                    </>
                  )}
                  <text x={cx} y={padT + plotH + 18} textAnchor="middle" fontSize="11" fill="#334155">
                    {String(lbl).slice(0, 14)}
                  </text>
                  <text x={cx} y={padT + plotH + 32} textAnchor="middle" fontSize="9.5" fill="#64748B">
                    n={n} · M={mean.toFixed(1)}
                  </text>
                </g>
              );
            })}
          </>
        );
      }
    }

    // 3. Scatter Plot + Regression Line (Regression / Correlation)
    const xVar =
      analysis.testType === 'regression' || analysis.testType === 'logistic'
        ? config.multiVars.find((v) => v !== config.depVar) ?? config.multiVars[0]
        : config.multiVars[1] ?? config.secondVar;
    const yVar =
      analysis.testType === 'regression' || analysis.testType === 'logistic'
        ? config.depVar
        : config.multiVars[0] ?? config.depVar;

    if (
      ['regression', 'logistic', 'correlation'].includes(analysis.testType) &&
      xVar &&
      yVar &&
      xVar !== yVar
    ) {
      const mx = variables.find((v) => v.name === xVar);
      const my = variables.find((v) => v.name === yVar);
      const pts: { x: number; y: number }[] = [];
      for (const r of rows) {
        const xv = r[xVar];
        const yv = r[yVar];
        if (isMissingValue(xv, mx) || isMissingValue(yv, my)) continue;
        const xn = typeof xv === 'number' ? xv : Number(xv);
        const yn = typeof yv === 'number' ? yv : Number(yv);
        if (Number.isFinite(xn) && Number.isFinite(yn)) pts.push({ x: xn, y: yn });
      }

      if (pts.length >= 2) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const padX = (maxX - minX || 1) * 0.08;
        const padY = (maxY - minY || 1) * 0.1;
        const xLo = minX - padX;
        const xHi = maxX + padX;
        const yLo = minY - padY;
        const yHi = maxY + padY;

        const xOf = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * plotW;
        const yOf = (v: number) => padT + plotH - ((v - yLo) / (yHi - yLo)) * plotH;

        const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
        const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
        let num = 0;
        let den = 0;
        for (const p of pts) {
          num += (p.x - meanX) * (p.y - meanY);
          den += (p.x - meanX) ** 2;
        }
        const slope = den > 0 ? num / den : 0;
        const intercept = meanY - slope * meanX;

        return (
          <>
            <text x={padL} y={20} fontSize="13" fontWeight="700" fill="#0F172A">
              Scatter Plot &amp; Garis Tren Linear: {yVar} vs {xVar}
            </text>
            <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
            <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" />
            <line
              x1={xOf(minX)}
              y1={yOf(intercept + slope * minX)}
              x2={xOf(maxX)}
              y2={yOf(intercept + slope * maxX)}
              stroke="#F59E0B"
              strokeWidth="2.2"
            />
            {pts.map((p, idx) => (
              <circle
                key={idx}
                cx={xOf(p.x)}
                cy={yOf(p.y)}
                r="4"
                fill="#0F766E"
                opacity="0.78"
                stroke="#FFF"
                strokeWidth="1"
              />
            ))}
            <text x={padL + plotW / 2} y={H - 12} textAnchor="middle" fontSize="11" fill="#334155">
              {xVar}
            </text>
            <text
              x={16}
              y={padT + plotH / 2}
              textAnchor="middle"
              fontSize="11"
              fill="#334155"
              transform={`rotate(-90 16 ${padT + plotH / 2})`}
            >
              {yVar}
            </text>
          </>
        );
      }
    }

    // 4. Frequencies Bar Chart
    if (analysis.testType === 'frequencies' && analysis.tables[0]) {
      const freqRows = analysis.tables[0].rows.filter(
        (r) => r[0] !== 'Total Valid' && r[0] !== 'Missing'
      );
      if (freqRows.length > 0) {
        const maxFreq = Math.max(1, ...freqRows.map((r) => Number(r[1]) || 0));
        const colW = plotW / freqRows.length;
        return (
          <>
            <text x={padL} y={20} fontSize="13" fontWeight="700" fill="#0F172A">
              Grafik Distribusi Frekuensi: {config.depVar}
            </text>
            <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
            <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" />
            {freqRows.map((r, i) => {
              const count = Number(r[1]) || 0;
              const barH = (count / maxFreq) * plotH;
              const barW = Math.min(48, colW * 0.65);
              const x = padL + colW * i + (colW - barW) / 2;
              const y = padT + plotH - barH;
              return (
                <g key={i}>
                  <rect x={x} y={y} width={barW} height={barH} fill="#0F766E" rx="3" />
                  <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize="10" fill="#0F172A">
                    {count}
                  </text>
                  <text
                    x={x + barW / 2}
                    y={padT + plotH + 16}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#334155"
                  >
                    {String(r[0]).slice(0, 12)}
                  </text>
                </g>
              );
            })}
          </>
        );
      }
    }

    // 5. Default fallback: Histogram of depVar or first multiVar
    const histVar = config.depVar || config.multiVars[0];
    const vec = histVar ? getNumericValues(rows, variables, histVar) : [];
    if (vec.length >= 2) {
      const minV = Math.min(...vec);
      const maxV = Math.max(...vec);
      const binCount = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(vec.length))));
      const binWidth = (maxV - minV || 1) / binCount;
      const bins = Array(binCount).fill(0);
      for (const x of vec) {
        const idx = Math.min(binCount - 1, Math.floor((x - minV) / binWidth));
        bins[idx]++;
      }
      const maxBin = Math.max(1, ...bins);
      const bw = plotW / binCount;

      return (
        <>
          <text x={padL} y={20} fontSize="13" fontWeight="700" fill="#0F172A">
            Histogram Distribusi: {histVar}
          </text>
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
          <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#CBD5E1" />
          {bins.map((b, i) => {
            const barH = (b / maxBin) * plotH;
            const x = padL + i * bw + 2;
            const y = padT + plotH - barH;
            return (
              <g key={i}>
                <rect x={x} y={y} width={Math.max(4, bw - 4)} height={barH} fill="#0F766E" opacity="0.85" rx="2" />
                <text x={x + bw / 2 - 2} y={y - 4} textAnchor="middle" fontSize="9.5" fill="#334155">
                  {b}
                </text>
                <text x={x + bw / 2 - 2} y={padT + plotH + 15} textAnchor="middle" fontSize="9" fill="#64748B">
                  {(minV + i * binWidth).toFixed(1)}
                </text>
              </g>
            );
          })}
        </>
      );
    }

    return (
      <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="12" fill="#64748B">
        {lang === 'id' ? 'Grafik tidak tersedia untuk kombinasi variabel ini.' : 'Chart unavailable.'}
      </text>
    );
  };

  return (
    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
            {lang === 'id' ? 'Visualisasi Interaktif' : 'Interactive Plot'}
          </span>
          {['anova', 'independent_t'].includes(analysis.testType) && (
            <div className="inline-flex rounded-md border border-stone-200 dark:border-slate-700 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setChartTab('primary')}
                className={`px-2 py-0.5 rounded ${
                  chartTab === 'primary'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Boxplot
              </button>
              <button
                type="button"
                onClick={() => setChartTab('secondary')}
                className={`px-2 py-0.5 rounded ${
                  chartTab === 'secondary'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Mean + 95% CI
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={exportSvg}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3 h-3" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={exportPng}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <ImageIcon className="w-3 h-3" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      <div className="rounded-lg bg-[#FBFBF9] border border-stone-200 p-2 overflow-x-auto">
        <svg
          ref={svgRef}
          viewBox="0 0 640 340"
          className="w-full max-w-[680px] h-auto mx-auto font-sans"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect x="0" y="0" width="640" height="340" fill="#FBFBF9" rx="6" />
          {renderChartContent()}
        </svg>
      </div>
    </div>
  );
};
