"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { Surface, SurfaceContent } from "@moritzbrantner/ui/shell";
import { Suspense, useState } from "react";
import { browserName, costViews, runHere, type CostView, type Live } from "@/lib/costs";
import { useQuery } from "@/lib/query";
import { ScalingChart } from "./scaling-chart";
import { Choice } from "./lab";

const source = "https://github.com/moritzbrantner/3d-lab/blob/main";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function Costs() {
  return (
    <Suspense fallback={<View show={() => {}} />}>
      <LinkedCosts />
    </Suspense>
  );
}

function LinkedCosts() {
  const [query, setQuery] = useQuery();
  return <View id={query.get("workload")} show={(workload) => setQuery({ workload }, "push")} />;
}

function View({ id, show }: { id?: string | null; show(id: string | undefined): void }) {
  const view = costViews.find((entry) => entry.id === id) ?? costViews[0];
  return (
    <div className="grid grid-cols-1 gap-5">
      <Choice
        label="Workload"
        hideLabel
        value={view.id}
        options={costViews.map(({ id, label }) => ({ value: id, label }))}
        onChange={(next) => show(next === costViews[0].id ? undefined : next)}
      />
      <p className="max-w-3xl px-1 leading-7 text-muted-foreground">{view.description}</p>
      <CostRun key={view.id} view={view} />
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
function CostRun({ view }: { view: CostView }) {
  const [live, setLive] = useState<Live[]>([]);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setLive([]);
    setRunning(true);
    await runHere(view, (row) => setLive((rows) => [...rows, row]));
    setRunning(false);
  };
  const done = live.length === view.rows.length;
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
          <ScalingChart
            rows={view.rows.map(({ size, counts }) => ({ size, values: counts }))}
            series={view.columns.flatMap(({ counter, label, stroke }) =>
              stroke ? [{ id: counter, label, stroke }] : [],
            )}
            unit={view.unit}
            size={view.size}
            log={view.log}
          />
        </SurfaceContent>
      </Surface>
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{view.size}</TableHead>
              {view.columns.map(({ counter, label }) => (
                <TableHead key={counter} className="text-right">
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody className="font-mono tabular-nums">
            {view.rows.map(({ size, counts }, index) => (
              <TableRow key={size}>
                <TableCell>{number.format(size)}</TableCell>
                {view.columns.map(({ counter }) => {
                  const milliseconds = live[index]?.milliseconds[counter];
                  return (
                    <TableCell key={counter} className="text-right">
                      {number.format(counts[counter])}
                      {milliseconds === undefined ? null : (
                        <div className="text-xs text-muted-foreground">
                          {number.format(milliseconds)} ms
                        </div>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {done ? (
        <p className="px-1 text-sm text-muted-foreground">
          Times measured once in {browserName(navigator.userAgent)}.
        </p>
      ) : null}
    </>
  );
}
