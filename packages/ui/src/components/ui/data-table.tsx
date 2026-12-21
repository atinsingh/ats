'use client';

import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowData,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';

import { cn } from '../../lib/utils';
import { Button } from './button';
import { Checkbox } from './checkbox';
import { Icon } from './icon';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './table';

export type { ColumnDef } from '@tanstack/react-table';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Classes for the column's cells and heading, e.g. `hidden md:table-cell`. */
    className?: string;
  }
}

export interface DataTableProps<T> {
  /** Says what the table lists; read out, not shown. */
  caption: string;
  columns: ColumnDef<T>[];
  data: T[];
  rowId: (row: T) => string;
  /** Name for the row's checkbox, e.g. the person's name. */
  rowLabel: (row: T) => string;
  selected: ReadonlySet<string>;
  onSelectedChange: (ids: Set<string>) => void;
  /** The row shown in the preview. */
  activeId?: string | null;
  /** `pointer` tells a click from a key, so motion can answer clicks only. */
  onPreview?: (row: T, by: 'pointer' | 'key') => void;
  /** The focused row changed while moving by key. */
  onMove?: (row: T) => void;
  onEscape?: () => void;
  /** Columns to leave out for now, by id, e.g. while a preview needs the room. */
  columnVisibility?: VisibilityState;
  pageSize?: number;
  className?: string;
}

/**
 * shadcn/ui Data Table on TanStack Table, for lists people work in all day.
 *
 * Each row has one link marked `data-row-link`; moving between rows moves real focus between
 * those links, so screen readers and Enter work with no extra roles. Keys count only while focus
 * is in the table (WCAG 2.1.4): arrows or J and K move, Space previews, X selects.
 */
export function DataTable<T>({
  caption,
  columns,
  data,
  rowId,
  rowLabel,
  selected,
  onSelectedChange,
  activeId,
  onPreview,
  onMove,
  onEscape,
  columnVisibility = {},
  pageSize = 100,
  className,
}: DataTableProps<T>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const body = React.useRef<HTMLTableSectionElement>(null);
  const rowSelection: RowSelectionState = React.useMemo(
    () => Object.fromEntries([...selected].map((id) => [id, true])),
    [selected],
  );

  const table = useReactTable({
    data,
    columns,
    getRowId: rowId,
    state: { sorting, columnVisibility, rowSelection },
    onSortingChange: setSorting,
    onRowSelectionChange: (next) => {
      const value = typeof next === 'function' ? next(rowSelection) : next;
      onSelectedChange(new Set(Object.keys(value).filter((k) => value[k])));
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });
  const rows = table.getRowModel().rows;
  const pages = table.getPageCount();
  const page = table.getState().pagination.pageIndex;

  // Arrow keys carry on into the next page: focus lands once its rows are on screen.
  const landing = React.useRef<'first' | 'last' | null>(null);
  React.useEffect(() => {
    if (!landing.current) return;
    const links = body.current?.querySelectorAll<HTMLElement>('[data-row-link]');
    const at = landing.current === 'first' ? 0 : (links?.length ?? 1) - 1;
    landing.current = null;
    links?.[at]?.focus();
    if (rows[at]) onMove?.(rows[at].original);
    // Only a page change lands focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') return onEscape?.();
    const link = (e.target as HTMLElement).closest<HTMLElement>('[data-row-link]');
    if (!link || e.metaKey || e.ctrlKey || e.altKey) return;
    const links = [...(body.current?.querySelectorAll<HTMLElement>('[data-row-link]') ?? [])];
    const at = links.indexOf(link);
    const key = e.key.toLowerCase();
    const to =
      key === 'arrowdown' || key === 'j'
        ? at + 1
        : key === 'arrowup' || key === 'k'
          ? at - 1
          : key === 'home'
            ? 0
            : key === 'end'
              ? links.length - 1
              : null;
    if (to !== null) {
      e.preventDefault();
      if (to >= links.length && table.getCanNextPage()) {
        landing.current = 'first';
        return table.nextPage();
      }
      if (to < 0 && table.getCanPreviousPage()) {
        landing.current = 'last';
        return table.previousPage();
      }
      if (!links[to]) return;
      links[to].focus();
      if (rows[to]) onMove?.(rows[to].original);
    } else if (key === ' ' && rows[at]) {
      e.preventDefault();
      onPreview?.(rows[at].original, 'key');
    } else if (key === 'x') {
      e.preventDefault();
      rows[at]?.toggleSelected();
    }
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      <div className="overflow-hidden rounded-lg bg-card shadow-card">
        <Table onKeyDown={onKeyDown}>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            {table.getHeaderGroups().map((g) => (
              <TableRow key={g.id} className="hover:bg-transparent">
                <TableHead scope="col" className="w-11 pl-4">
                  <Checkbox
                    aria-label="Select everyone on this page"
                    checked={
                      table.getIsAllPageRowsSelected()
                        ? true
                        : table.getIsSomePageRowsSelected()
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={(v) => table.toggleAllPageRowsSelected(Boolean(v))}
                  />
                </TableHead>
                {g.headers.map((h) => {
                  const dir = h.column.getIsSorted();
                  const label = flexRender(h.column.columnDef.header, h.getContext());
                  return (
                    <TableHead
                      key={h.id}
                      scope="col"
                      className={h.column.columnDef.meta?.className}
                      aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {h.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className="-mx-2 inline-flex h-9 items-center gap-1 rounded-md px-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {label}
                          <Icon
                            name={
                              dir === 'asc'
                                ? 'chevron-up'
                                : dir === 'desc'
                                  ? 'chevron-down'
                                  : 'chevrons-up-down'
                            }
                            size={12}
                            className={dir ? 'text-foreground' : 'opacity-60'}
                          />
                        </button>
                      ) : (
                        label
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody ref={body}>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? 'selected' : undefined}
                onClick={(e) => {
                  // Links, boxes and selected text keep their own meaning.
                  if ((e.target as HTMLElement).closest('a,button,input,[role=checkbox]')) return;
                  if (window.getSelection()?.toString()) return;
                  onPreview?.(row.original, 'pointer');
                }}
                className={cn(
                  'h-row transition-none data-[state=selected]:bg-selected',
                  onPreview && 'cursor-pointer',
                  activeId === row.id && 'bg-muted shadow-[inset_3px_0_0_rgb(var(--primary))]',
                )}
              >
                <TableCell className="w-11 py-0 pl-4">
                  <Checkbox
                    aria-label={`Select ${rowLabel(row.original)}`}
                    checked={row.getIsSelected()}
                    onCheckedChange={(v) => row.toggleSelected(Boolean(v))}
                  />
                </TableCell>
                {row.getVisibleCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cn('max-w-[20rem] py-1', cell.column.columnDef.meta?.className)}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-end gap-3 text-small">
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            Previous
          </Button>
          <span className="tabular-nums">
            Page {page + 1} of {pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
