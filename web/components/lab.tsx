"use client";

import {
  PageContent,
  PageDescription,
  PageHeader,
  PageTitle,
  Surface,
  SurfaceContent,
  SurfaceDescription,
  SurfaceHeader,
  SurfaceTitle,
} from "@moritzbrantner/ui/shell";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Checkbox } from "@moritzbrantner/ui/components/stable/checkbox";
import {
  DescriptionList,
  DescriptionListDetail,
  DescriptionListItem,
  DescriptionListTerm,
} from "@moritzbrantner/ui/components/stable/description-list";
import { Label } from "@moritzbrantner/ui/components/stable/label";
import { NativeSelect } from "@moritzbrantner/ui/components/stable/native-select";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { useId, type ComponentProps, type ReactNode } from "react";

/** Canvas or canvas host. The scene stays transparent, so the background follows the theme. */
export const viewportClass =
  "block h-[45dvh] sm:h-[min(62dvh,34rem)] w-full min-w-0 touch-none overflow-hidden rounded-md border border-border bg-muted/40 outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

export function LabPage(props: { title: string; description: string; children: ReactNode }) {
  return (
    <PageContent className="grid-cols-1">
      <PageHeader>
        <div className="grid gap-1">
          <PageTitle>{props.title}</PageTitle>
          <PageDescription>{props.description}</PageDescription>
        </div>
      </PageHeader>
      {props.children}
    </PageContent>
  );
}

/** One experiment: the viewport and what belongs under it on the left, its controls on the right. */
export function Lab(props: {
  id: string;
  title: string;
  description?: ReactNode;
  viewport: ReactNode;
  controls: ReactNode;
  controlsLabel?: string;
}) {
  return (
    <Surface aria-labelledby={props.id} className="grid content-start gap-4">
      <SurfaceHeader>
        <SurfaceTitle id={props.id}>{props.title}</SurfaceTitle>
        {props.description ? <SurfaceDescription>{props.description}</SurfaceDescription> : null}
      </SurfaceHeader>
      <SurfaceContent className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid min-w-0 content-start gap-4">{props.viewport}</div>
        <aside
          aria-label={props.controlsLabel ?? `${props.title} controls`}
          className="grid min-w-0 content-start gap-5"
        >
          {props.controls}
        </aside>
      </SurfaceContent>
    </Surface>
  );
}

/** Buttons for one choice out of a few. */
export function Choice<T extends string | number>(props: {
  label: string;
  hideLabel?: boolean;
  value: T | null;
  options: readonly { value: T; label: string; disabled?: boolean; title?: string }[];
  /** Undefined while nothing could keep a choice: the buttons are then disabled. */
  onChange: ((value: T) => void) | undefined;
  className?: string;
}) {
  const { onChange } = props;
  const id = useId();
  return (
    <div className={cn("grid gap-2", props.className)}>
      <span id={id} className={props.hideLabel ? "sr-only" : "text-sm font-medium"}>
        {props.label}
      </span>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        {props.options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={option.value === props.value ? "default" : "outline"}
            aria-pressed={option.value === props.value}
            disabled={option.disabled || !onChange}
            title={option.title}
            onClick={onChange && (() => onChange(option.value))}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function Check(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="-ml-3 flex items-center">
      <Checkbox
        id={id}
        checked={props.checked}
        onCheckedChange={(checked) => props.onChange(checked === true)}
      />
      <Label htmlFor={id} className="min-h-10 flex-1 cursor-pointer">
        {props.label}
      </Label>
    </div>
  );
}

export function Pick({ label, ...props }: { label: string } & ComponentProps<typeof NativeSelect>) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} className="w-full" {...props} />
    </div>
  );
}

export type Fact = {
  label: string;
  value: ReactNode;
  /** Stable name for browser evidence. */
  readout?: string;
};

export function Facts(props: { title?: string; facts: readonly Fact[]; className?: string }) {
  return (
    <section className={cn("grid gap-2", props.className)}>
      {props.title ? <h3 className="text-sm font-medium">{props.title}</h3> : null}
      <DescriptionList className="gap-0">
        {props.facts.map((fact) => (
          <DescriptionListItem
            key={fact.label}
            className="flex justify-between gap-4 py-1.5 last:pb-1.5 sm:gap-4"
          >
            <DescriptionListTerm className="font-normal">{fact.label}</DescriptionListTerm>
            <DescriptionListDetail
              data-readout={fact.readout}
              className="text-right font-mono text-xs leading-5 tabular-nums"
            >
              {fact.value}
            </DescriptionListDetail>
          </DescriptionListItem>
        ))}
      </DescriptionList>
    </section>
  );
}

export function Note(props: { title: string; children: ReactNode }) {
  return (
    <section className="grid content-start gap-1.5 text-sm leading-6 [&_code]:font-mono [&_code]:text-xs [&_p]:text-muted-foreground">
      <h3 className="font-medium">{props.title}</h3>
      {props.children}
    </section>
  );
}

/** Explanations that belong to an experiment but are read after it. */
export function Notes(props: { children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-5 px-1 md:grid-cols-2 xl:grid-cols-3">{props.children}</div>
  );
}
