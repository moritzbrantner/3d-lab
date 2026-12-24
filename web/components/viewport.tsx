"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";

export const ORBIT_HINT = "Drag to turn the view. Scroll or pinch to zoom.";

const DRAWS = "viewport-draws";
const CANNOT_DRAW = "viewport-cannot-draw";

/**
 * Creates the renderer of a scene inside a `Viewport`. Returns null when the browser
 * gives no WebGL context; the `Viewport` then says so and the page around it stays.
 */
export function createRenderer(
  host: HTMLElement,
  parameters: THREE.WebGLRendererParameters = {},
): THREE.WebGLRenderer | null {
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: host instanceof HTMLCanvasElement ? host : undefined,
      antialias: true,
      alpha: true,
      ...parameters,
    });
  } catch {
    // three.js has already logged the reason.
  }
  host.dispatchEvent(new Event(renderer ? DRAWS : CANNOT_DRAW, { bubbles: true }));
  return renderer;
}

/** A finger that moves up or down scrolls the page, one that starts sideways turns the view. */
export function letTouchScroll(canvas: HTMLCanvasElement) {
  canvas.style.touchAction = "pan-y";
}

export const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Problem = "no-webgl" | "context-lost";

const problemCopy: Record<Problem, { title: string; help: string }> = {
  "no-webgl": {
    title: "This browser cannot draw the 3D view",
    help: "The view needs WebGL. Turn on hardware acceleration in the browser settings, or open this page in another browser.",
  },
  "context-lost": {
    title: "The browser stopped this 3D view",
    help: "The graphics card was reset or ran out of memory. If the view does not come back, reload the page.",
  },
};

/** Puts what a visitor needs to know about a scene over it, and how to move it below it. */
export function Viewport(props: { children: ReactNode; hint?: ReactNode; loading?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  // These run before the effect of the surrounding lab, which creates the renderer.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const outcomes: [string, Problem | null][] = [
      [DRAWS, null],
      [CANNOT_DRAW, "no-webgl"],
      ["webglcontextlost", "context-lost"],
      ["webglcontextrestored", null],
    ];
    const listeners = outcomes.map(([type, next]) => {
      const listener = () => setProblem(next);
      // Context events do not bubble, so listen on the way down.
      host.addEventListener(type, listener, true);
      return () => host.removeEventListener(type, listener, true);
    });
    return () => listeners.forEach((remove) => remove());
  }, []);

  return (
    <div className="grid gap-2">
      <div ref={hostRef} className="relative">
        {props.children}
        {problem ? (
          <div
            role="alert"
            className="absolute inset-0 grid place-content-center gap-1 rounded-md border border-border bg-muted p-6 text-center text-sm leading-6"
          >
            <p className="font-medium">{problemCopy[problem].title}</p>
            <p className="max-w-sm text-muted-foreground">{problemCopy[problem].help}</p>
          </div>
        ) : props.loading ? (
          <p
            role="status"
            className="pointer-events-none absolute inset-0 grid place-content-center p-6 text-center text-sm text-muted-foreground"
          >
            {props.loading}
          </p>
        ) : null}
      </div>
      {props.hint && !problem ? (
        <p className="text-sm text-muted-foreground">{props.hint}</p>
      ) : null}
    </div>
  );
}
