import React, { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { DeseqGeneRow, GeneDirection, LooFragileGeneRow } from '@shared/types';

type SortField =
  | 'symbol'
  | 'gene_id'
  | 'baseMean'
  | 'log2FoldChange'
  | 'log2FoldChange_shrunk'
  | 'lfcSE'
  | 'stat'
  | 'pvalue'
  | 'padj'
  | 'pi_score';

interface VirtualizedDeseqTableProps {
  rows: DeseqGeneRow[];
  selectedGene: string | null;
  onSelectGene: (row: DeseqGeneRow) => void;
  heightPx?: number;
  fillHeight?: boolean;
  fragileGeneMap?: Record<string, LooFragileGeneRow>;
}

const ROW_HEIGHT = 26;
const OVERSCAN = 10;

function formatScientific(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (val === 0) return '0.00e+0';
  if (Math.abs(val) < 0.001 || Math.abs(val) >= 10000) {
    return val.toExponential(2);
  }
  return val.toFixed(4);
}

function formatNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits);
}

export const VirtualizedDeseqTable: React.FC<VirtualizedDeseqTableProps> = ({
  rows,
  selectedGene,
  onSelectGene,
  heightPx = 420,
  fillHeight = false,
  fragileGeneMap,
}) => {
  const [search, setSearch] = useState('');
  const [dirFilter, setDirFilter] = useState<'ALL' | 'SIG' | GeneDirection>('ALL');
  const [sortField, setSortField] = useState<SortField>('padj');
  const [sortAsc, setSortAsc] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (dirFilter === 'SIG' && r.direction === 'NS') return false;
      if (
        dirFilter !== 'ALL' &&
        dirFilter !== 'SIG' &&
        r.direction !== dirFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.symbol.toLowerCase().includes(q) ||
        r.gene_id.toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const an =
        typeof av === 'number' && Number.isFinite(av)
          ? av
          : sortAsc
          ? Number.POSITIVE_INFINITY
          : Number.NEGATIVE_INFINITY;
      const bn =
        typeof bv === 'number' && Number.isFinite(bv)
          ? bv
          : sortAsc
          ? Number.POSITIVE_INFINITY
          : Number.NEGATIVE_INFINITY;
      return sortAsc ? an - bn : bn - an;
    });
    return sorted;
  }, [rows, search, dirFilter, sortField, sortAsc]);

  const effectiveHeight = fillHeight ? Math.max(heightPx, 720) : heightPx;
  const totalHeight = filteredAndSorted.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(effectiveHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(filteredAndSorted.length, startIndex + visibleCount);
  const visibleRows = filteredAndSorted.slice(startIndex, endIndex);
  const paddingTop = startIndex * ROW_HEIGHT;
  const paddingBottom = Math.max(0, totalHeight - endIndex * ROW_HEIGHT);

  const handleSort = (field: SortField): void => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field === 'symbol' || field === 'gene_id' || field === 'padj' || field === 'pvalue');
    }
  };

  const renderSortIcon = (field: SortField): React.ReactNode => {
    if (sortField !== field) return null;
    return sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />;
  };

  return (
    <div
      className="panel"
      data-testid="deseq-table-panel"
      style={
        fillHeight
          ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }
          : undefined
      }
    >
      <div
        className="panel-header"
        style={{ gap: 6, flexWrap: 'wrap', padding: '5px 8px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Search size={13} />
          <input
            type="text"
            className="input"
            placeholder="Search gene or Ensembl..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setScrollTop(0);
              if (containerRef.current) containerRef.current.scrollTop = 0;
            }}
            style={{ width: 175 }}
            data-testid="deseq-gene-search"
          />
          <select
            className="select"
            value={dirFilter}
            onChange={(e) => {
              setDirFilter(e.target.value as 'ALL' | 'SIG' | GeneDirection);
              setScrollTop(0);
              if (containerRef.current) containerRef.current.scrollTop = 0;
            }}
            data-testid="deseq-direction-filter"
          >
            <option value="ALL">All genes ({rows.length.toLocaleString()})</option>
            <option value="SIG">
              All Significant (
              {rows.filter((r) => r.direction !== 'NS').length.toLocaleString()})
            </option>
            <option value="Up">
              Up ({rows.filter((r) => r.direction === 'Up').length.toLocaleString()})
            </option>
            <option value="Down">
              Down (
              {rows.filter((r) => r.direction === 'Down').length.toLocaleString()})
            </option>
            <option value="NS">
              NS ({rows.filter((r) => r.direction === 'NS').length.toLocaleString()})
            </option>
          </select>
        </div>
        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {filteredAndSorted.length.toLocaleString()} genes • Click row for Beeswarm
        </span>
      </div>

      <div
        ref={containerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{
          height: fillHeight ? undefined : heightPx,
          flex: fillHeight ? 1 : undefined,
          minHeight: fillHeight ? 220 : undefined,
          overflowY: 'auto',
          overflowX: 'auto',
          position: 'relative',
        }}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('symbol')}>
                Symbol {renderSortIcon('symbol')}
              </th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('gene_id')}>
                Gene ID {renderSortIcon('gene_id')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('baseMean')}
              >
                baseMean {renderSortIcon('baseMean')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('log2FoldChange')}
              >
                log₂FC {renderSortIcon('log2FoldChange')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('log2FoldChange_shrunk')}
              >
                log₂FC (shrunk) {renderSortIcon('log2FoldChange_shrunk')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('lfcSE')}
              >
                lfcSE {renderSortIcon('lfcSE')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('stat')}
              >
                Wald stat {renderSortIcon('stat')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('pvalue')}
              >
                pvalue {renderSortIcon('pvalue')}
              </th>
              <th
                style={{ cursor: 'pointer', textAlign: 'right' }}
                onClick={() => handleSort('padj')}
              >
                padj {renderSortIcon('padj')}
              </th>
              <th>Dir</th>
            </tr>
          </thead>
          <tbody>
            {paddingTop > 0 && (
              <tr style={{ height: paddingTop }}>
                <td colSpan={10} style={{ padding: 0, border: 'none' }} />
              </tr>
            )}
            {visibleRows.map((row) => {
              const isSelected =
                selectedGene !== null &&
                (selectedGene === row.symbol || selectedGene === row.gene_id);
              const fragileInfo =
                fragileGeneMap?.[row.gene_id] ?? fragileGeneMap?.[row.symbol];
              const badgeCls =
                row.direction === 'Up'
                  ? 'badge-alert'
                  : row.direction === 'Down'
                  ? 'badge-info'
                  : 'badge-neutral';
              return (
                <tr
                  key={row.gene_id}
                  className={isSelected ? 'selected-row' : undefined}
                  style={{ height: ROW_HEIGHT, cursor: 'pointer' }}
                  onClick={() => onSelectGene(row)}
                  data-testid={`deseq-row-${row.symbol}`}
                >
                  <td style={{ fontWeight: 600, fontStyle: 'italic' }}>
                    <span>{row.symbol}</span>
                    {fragileInfo?.is_fragile && (
                      <span
                        className="badge badge-warning"
                        style={{ marginLeft: 5, fontStyle: 'normal', fontSize: 10 }}
                        title={`${fragileInfo.reason} (worst dropped: ${fragileInfo.worst_dropped_sample})`}
                        data-testid={`fragile-badge-${row.symbol}`}
                      >
                        Fragile
                      </span>
                    )}
                  </td>
                  <td className="mono" style={{ color: 'var(--text-muted)' }}>
                    {row.gene_id}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatNum(row.baseMean, 1)}
                  </td>
                  <td
                    className="mono"
                    style={{
                      textAlign: 'right',
                      color:
                        row.log2FoldChange > 0
                          ? '#b91c1c'
                          : row.log2FoldChange < 0
                          ? '#1d4ed8'
                          : undefined,
                    }}
                  >
                    {formatNum(row.log2FoldChange, 3)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatNum(row.log2FoldChange_shrunk, 3)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatNum(row.lfcSE, 3)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatNum(row.stat, 2)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {formatScientific(row.pvalue)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                    {formatScientific(row.padj)}
                  </td>
                  <td>
                    <span className={`badge ${badgeCls}`}>{row.direction}</span>
                  </td>
                </tr>
              );
            })}
            {paddingBottom > 0 && (
              <tr style={{ height: paddingBottom }}>
                <td colSpan={10} style={{ padding: 0, border: 'none' }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
