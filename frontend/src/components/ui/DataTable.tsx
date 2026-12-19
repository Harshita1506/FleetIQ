"use client";

import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from "lucide-react";
import { SkeletonTable } from "./SkeletonTable";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  mono?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => React.ReactNode;
  widthClass?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: Array<DataTableColumn<T>>;
  getRowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  searchPredicate?: (row: T, query: string) => boolean;
  selectedRowKey?: string | number | null;
  onRowClick?: (row: T) => void;
  toolbarRight?: React.ReactNode;
  maxHeightClass?: string;
  skeletonRows?: number;
  className?: string;
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = "No records found",
  emptyDescription = "Adjust your active filters or search criteria to see matching rows.",
  searchable = false,
  searchPlaceholder = "Search records...",
  searchPredicate,
  selectedRowKey = null,
  onRowClick,
  toolbarRight,
  maxHeightClass = "",
  skeletonRows = 6,
  className = "",
}: DataTableProps<T>) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const handleSort = (col: DataTableColumn<T>) => {
    if (!col.sortable) return;
    if (sortKey === col.key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(col.key);
      setSortDir("desc");
    }
  };

  const processedRows = useMemo(() => {
    let rows = data;
    const q = searchQuery.trim().toLowerCase();
    if (searchable && q) {
      rows = rows.filter((row) => {
        if (searchPredicate) return searchPredicate(row, q);
        return JSON.stringify(row).toLowerCase().includes(q);
      });
    }

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col && col.sortable) {
        rows = [...rows].sort((a, b) => {
          const av = col.sortValue
            ? col.sortValue(a)
            : ((a as Record<string, unknown>)[col.key] as string | number | null | undefined);
          const bv = col.sortValue
            ? col.sortValue(b)
            : ((b as Record<string, unknown>)[col.key] as string | number | null | undefined);

          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;

          if (typeof av === "number" && typeof bv === "number") {
            return sortDir === "asc" ? av - bv : bv - av;
          }
          const cmp = String(av).localeCompare(String(bv), undefined, {
            numeric: true,
            sensitivity: "base",
          });
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }

    return rows;
  }, [data, columns, searchable, searchQuery, searchPredicate, sortKey, sortDir]);

  if (error) {
    return (
      <div
        role="alert"
        className={`rounded-xl border border-[#F43F5E]/35 bg-[#F43F5E]/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200 ${className}`}
      >
        <span>{error}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 font-semibold text-rose-100 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F43F5E]"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (loading && data.length === 0) {
    return (
      <SkeletonTable
        rows={skeletonRows}
        columns={Math.max(columns.length, 4)}
        className={className}
      />
    );
  }

  return (
    <div
      className={`rounded-xl border border-[#242424] bg-surface-panel overflow-hidden ${className}`}
    >
      {(searchable || toolbarRight) && (
        <div className="px-4 py-3 border-b border-[#242424] flex flex-wrap items-center justify-between gap-3 bg-surface-inset/80">
          {searchable ? (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search
                className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-canvas border border-[#242424] text-xs text-white placeholder:text-[#737373] focus:outline-none focus:border-[#F47716] transition"
              />
            </div>
          ) : (
            <div />
          )}
          {toolbarRight && <div className="flex items-center gap-2">{toolbarRight}</div>}
        </div>
      )}

      <div className={`overflow-x-auto ${maxHeightClass ? `${maxHeightClass} overflow-y-auto` : ""}`}>
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-inset border-b border-[#242424] sticky top-0 z-10">
            <tr>
              {columns.map((col) => {
                const alignClass =
                  col.align === "right"
                    ? "text-right"
                    : col.align === "center"
                      ? "text-center"
                      : "text-left";
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap ${alignClass} ${col.widthClass ?? ""}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className={`inline-flex items-center gap-1 hover:text-white transition focus:outline-none focus-visible:text-[#FF8A24] ${
                          col.align === "right" ? "flex-row-reverse" : ""
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="w-3 h-3 text-[#F47716]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#F47716]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-[#525252]" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-[#242424]/70 text-xs">
            {processedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-[#A3A3A3]"
                >
                  <div className="font-medium text-white">{emptyTitle}</div>
                  <div className="text-[11px] text-[#737373] mt-1">
                    {emptyDescription}
                  </div>
                </td>
              </tr>
            ) : (
              processedRows.map((row, idx) => {
                const key = getRowKey(row, idx);
                const isSelected = selectedRowKey !== null && selectedRowKey === key;
                const clickable = Boolean(onRowClick);
                return (
                  <tr
                    key={key}
                    onClick={clickable ? () => onRowClick?.(row) : undefined}
                    onKeyDown={
                      clickable
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick?.(row);
                            }
                          }
                        : undefined
                    }
                    tabIndex={clickable ? 0 : undefined}
                    className={`transition-colors ${
                      isSelected
                        ? "bg-[#F47716]/10"
                        : clickable
                          ? "hover:bg-surface-elevated/90 cursor-pointer focus:outline-none focus-visible:bg-surface-elevated"
                          : "hover:bg-surface-elevated/50"
                    }`}
                  >
                    {columns.map((col) => {
                      const alignClass =
                        col.align === "right"
                          ? "text-right"
                          : col.align === "center"
                            ? "text-center"
                            : "text-left";
                      return (
                        <td
                          key={col.key}
                          className={`px-4 py-2.5 text-neutral-200 whitespace-nowrap ${alignClass} ${
                            col.mono ? "font-mono tabular-nums" : ""
                          }`}
                        >
                          {col.render(row)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
