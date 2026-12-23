"use client";

import { ChartLines } from "@moritzbrantner/charts/plain";
import { Table, type TableColumnDef } from "@moritzbrantner/tables/table";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Surface, SurfaceContent } from "@moritzbrantner/ui/shell";
import { Suspense, useState } from "react";
import {
  benchmarks,
  browserName,
  runHere,
  type Benchmark,
  type Live,
  type Row,
} from "@/lib/benchmarks";
import { useQuery } from "@/lib/query";
import { Choice } from "./lab";

const source = "https://github.com/moritzbrantner/3d-lab/blob/main";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function Benchmarks() {
  return (
    <Suspense fallback={<View show={() => {}} />}>
      <LinkedBenchmarks />
    </Suspense>
  );
}

function LinkedBenchmarks() {
  const [query, setQuery] = useQuery();
  return <View id={query.get("workload")} show={(workload) => setQuery({ workload }, "push")} />;
}

function View({ id, show }: { id?: string | null; show(id: string | undefined): void }) {
  const view = benchmarks.find((entry) => entry.id === id) ?? benchmarks[0];
  return (
    <div className="grid grid-cols-1 gap-5">
      <Choice
        label="Workload"
        hideLabel
        value={view.id}
        options={benchmarks.map(({ id, label }) => ({ value: id, label }))}
        onChange={(next) => show(next === benchmarks[0].id ? undefined : next)}
      />
      <p className="max-w-3xl px-1 leading-7 text-muted-foreground">{view.description}</p>
      <BenchmarkRun key={view.id} view={view} />
      <p className="flex flex-wrap gap-x-5 gap-y-2 px-1 text-sm">
        <a
          className="text-primary underline underline-offset-4"
          href={`${source}/web/lib/workloads.ts`}
        >
          Source of this workload
        </a>
        <a
          className="text-primary underline underline-offset-4"
          href={`${source}/.performance/contract.json`}
        >
          Limits checked in CI
        </a>
      </p>
    </div>
  );
}

/** The button, the chart and the table, which shows the times of a run. */
function BenchmarkRun({ view }: { view: Benchmark }) {
  const [live, setLive] = useState<Live[]>([]);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setLive([]);
    setRunning(true);
    await runHere(view, (row) => setLive((rows) => [...rows, row]));
    setRunning(false);
  };
  const done = live.length === view.rows.length;
  const columns: TableColumnDef<Row>[] = [
    { id: "size", header: view.size, accessor: (row) => number.format(row.size) },
    ...view.columns.map(({ counter, label }): TableColumnDef<Row> => ({
      id: counter,
      header: label,
      accessor: (row) => row.counts[counter],
      align: "end",
      cell: ({ value, rowIndex }) => {
        const milliseconds = live[rowIndex]?.milliseconds[counter];
        return (
          <>
            {number.format(Number(value))}
            {milliseconds === undefined ? null : (
              <div className="text-xs text-muted-foreground">{number.format(milliseconds)} ms</div>
            )}
          </>
        );
      },
    })),
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Button disabled={running} onClick={run}>
          Run in this browser
        </Button>
        <p role="status" className="text-sm">
          {running
            ? "Running"
            : !done
              ? null
              : live.every((row) => row.matches)
                ? "Every count matches."
                : "Some counts differ from the committed ones."}
        </p>
      </div>
      <Surface aria-label="Chart">
        <SurfaceContent>
          <ChartLines
            ariaLabel={`${view.unit} by ${view.size.toLowerCase()}. The table below has every value.`}
            series={view.columns
              .filter(({ charted }) => charted)
              .map(({ counter, label }) => ({
                id: counter,
                label,
                points: view.rows.map(({ size, counts }) => ({ x: size, y: counts[counter] })),
              }))}
            xLabel={view.size}
            xScale="even"
            yLabel={view.unit}
            yScale={view.log ? "log" : "linear"}
          />
        </SurfaceContent>
      </Surface>
      <Table
        ariaLabel="All counts"
        columns={columns}
        density="compact"
        rowKey="size"
        rows={view.rows}
      />
      {done ? (
        <p className="px-1 text-sm text-muted-foreground">
          Times measured once in {browserName(navigator.userAgent)}.
        </p>
      ) : null}
    </>
  );
}
