'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Empty } from './ui';

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Plain value used for sorting, search and CSV export. Numeric columns sort by number. */
  value?: (row: T) => string | number | null;
  numeric?: boolean;
  nowrap?: boolean;
  width?: string;
}

interface Props<T> {
  name: string;
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initialSort?: { id: string; descending?: boolean };
  onRowClick?: (row: T) => void;
  filters?: ReactNode;
  toolbar?: boolean;
  empty: { title: string; hint?: string };
}

/** Spreadsheets run cells that start with these characters as formulas. */
const csvCell = (value: string | number | null): string => {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[=+@\t\r]|^-(?!\d)/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function DataTable<T>({ name, rows, columns, rowKey, initialSort, onRowClick, filters, toolbar = true, empty }: Props<T>) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(initialSort);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!toolbar) return;
    const focusSearch = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input, select, textarea');
      if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, [toolbar]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matched = needle
      ? rows.filter((row) => columns.some((c) => String(c.value?.(row) ?? '').toLowerCase().includes(needle)))
      : rows;
    const column = columns.find((c) => c.id === sort?.id);
    const by = column?.value;
    if (!by) return matched;
    const direction = sort?.descending ? -1 : 1;
    return [...matched].sort((a, b) => {
      const [x, y] = [by(a), by(b)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return (column.numeric ? Number(x) - Number(y) : String(x).localeCompare(String(y))) * direction;
    });
  }, [rows, columns, query, sort]);

  function exportCsv() {
    const exported = columns.filter((c) => c.value);
    const lines = [
      exported.map((c) => csvCell(c.header)).join(','),
      ...visible.map((row) => exported.map((c) => csvCell(c.value!(row))).join(',')),
    ];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      {toolbar && (
        <div className="toolbar">
          <label className="search">
            <Icon name="search" />
            <input ref={search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter" aria-label="Filter" />
            <kbd>/</kbd>
          </label>
          {filters}
          <span className="spacer" />
          <span className="note num">{visible.length === rows.length ? `${rows.length} rows` : `${visible.length} of ${rows.length} rows`}</span>
          <button className="icon-button" onClick={exportCsv} disabled={visible.length === 0} aria-label="Export CSV" title="Export CSV"><Icon name="download" /></button>
        </div>
      )}
      {visible.length === 0 ? (
        <Empty title={rows.length ? 'No Matching Rows' : empty.title}>{rows.length ? undefined : empty.hint}</Empty>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((c) => {
                  const active = sort?.id === c.id;
                  return (
                    <th key={c.id} className={c.numeric ? 'right' : undefined} style={{ width: c.width }} aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                      {c.value ? (
                        <button onClick={() => setSort({ id: c.id, descending: active ? !sort.descending : c.numeric })}>
                          {c.header}
                          <span className="sort" aria-hidden>{active ? (sort.descending ? '↓' : '↑') : ''}</span>
                        </button>
                      ) : c.header}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={onRowClick ? 'clickable' : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick && (() => onRowClick(row))}
                  onKeyDown={onRowClick && ((e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row); })}
                >
                  {columns.map((c) => <td key={c.id} className={c.numeric ? 'right num' : c.nowrap ? 'nowrap' : undefined}>{c.cell(row)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
