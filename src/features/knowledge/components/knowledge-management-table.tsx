import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_text,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type { TableOptions } from "@tanstack/react-table";
import { ArrowDown, ArrowDownUp, ArrowUp } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

import * as m from "../../../paraglide/messages.js";

export const managementTableFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text },
});

const defaultColumn = { sortFn: "text" } as const;

export function ManagementTable<TRow extends { _id: string }>({
  rows,
  columns,
  label,
  empty,
  searchLabel,
  searchHelp,
}: {
  rows: Array<TRow>;
  columns: TableOptions<typeof managementTableFeatures, TRow>["columns"];
  label: string;
  empty: string;
  searchLabel?: string;
  searchHelp?: string;
}) {
  const id = useId();
  const [search, setSearch] = useState("");
  const query = search.trim();
  const table = useTable({
    features: managementTableFeatures,
    data: rows,
    columns,
    defaultColumn,
    getRowId: (row) => row._id,
    enableMultiSort: false,
    globalFilterFn: "includesString",
    state: { globalFilter: query },
    onGlobalFilterChange: setSearch,
  });
  const results = table.getRowModel().rows;

  return (
    <>
      {searchLabel && (
        <Field>
          <FieldLabel htmlFor={id}>{searchLabel}</FieldLabel>
          <Input
            id={id}
            type="search"
            value={search}
            aria-describedby={searchHelp ? `${id}-help` : undefined}
            onChange={(event) => table.setGlobalFilter(event.currentTarget.value)}
          />
          {searchHelp && <FieldDescription id={`${id}-help`}>{searchHelp}</FieldDescription>}
        </Field>
      )}
      {results.length === 0 ? (
        <Empty role="status">
          <EmptyHeader>
            <EmptyTitle>{query ? m.frosty_sienna_finch() : empty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table aria-label={label}>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const sort = header.column.getIsSorted();
                  const Icon = sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowDownUp;
                  return (
                    <TableHead
                      key={header.id}
                      scope="col"
                      aria-sort={
                        sort === "asc" ? "ascending" : sort === "desc" ? "descending" : undefined
                      }
                    >
                      {header.column.getCanSort() ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="-ml-2"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          <table.FlexRender header={header} />
                          <Icon data-icon="inline-end" aria-hidden="true" />
                        </Button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {results.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className="wrap-break-word whitespace-normal">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
