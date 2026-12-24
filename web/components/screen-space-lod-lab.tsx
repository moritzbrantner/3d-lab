"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import * as THREE from "three";
import {
  distanceAt,
  distanceRange,
  findPolicy,
  findViewport,
  hysteresisPercents,
  initialLodLabState,
  pixelBudgets,
  reduceLodLab,
  screenSpaceLodEvidence as evidence,
  viewportHeights,
  type LodLabAction,
  type LodLabState,
  type LodSwitch,
} from "@/lib/screen-space-lod";
import { PrecisionRange } from "./PrecisionRange";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { Check, Choice, Facts, Lab, Note, viewportClass } from "./lab";
import { Viewport, createRenderer } from "./viewport";

const range = distanceRange(evidence);
const budgets = pixelBudgets(evidence);
const hysteresisOptions = hysteresisPercents(evidence);
const reduce = (state: LodLabState, action: LodLabAction) => reduceLodLab(evidence, state, action);
const tallestViewport = viewportHeights(evidence).at(-1)!;
/** Space the canvas may take; the canvas then snaps to a Rust-evaluated height within it. */
/** On a phone the controls are below the view, so leave room to see both. */
const availableViewportHeight = () =>
  Math.round(window.innerHeight * (window.innerWidth < 640 ? 0.45 : 0.72));
const formatPixels = (value: number) => (value < 10 ? value.toFixed(2) : value.toFixed(1));

function SwitchList({
  label,
  switches,
  onJump,
}: {
  label: string;
  switches: LodSwitch[];
  onJump: (distance: number) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {switches.length === 0 ? (
          <span className="text-sm text-muted-foreground">No switch in range</span>
        ) : (
          switches.map((entry) => {
            const distance = distanceAt(evidence, entry.distanceIndex);
            return (
              <Button
                key={`${entry.from}-${entry.to}`}
                size="sm"
                variant="outline"
                onClick={() => onJump(distance)}
                title={`Move the camera to ${distance}`}
              >
                L{entry.from} to L{entry.to} at {distance}
              </Button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function ScreenSpaceLodLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, dispatch] = useReducer(reduce, undefined, () =>
    initialLodLabState(evidence, tallestViewport, 6, 2, 25),
  );
  const [wireframe, setWireframe] = useState(true);
  const [compare, setCompare] = useState(false);
  const distance = distanceAt(evidence, state.distanceIndex);
  const viewRef = useRef({ distance, level: state.shownLevel, wireframe, compare });
  viewRef.current = { distance, level: state.shownLevel, wireframe, compare };
  const viewport = findViewport(evidence, state.viewportHeight);
  const policy = findPolicy(viewport, state.maxPixelError, state.hysteresisPercent);
  const projected = viewport.projectedErrorPixels[state.distanceIndex];
  const shown = evidence.levels[state.shownLevel];

  // The canvas is rendered at exactly the Rust-evaluated height in state, so the
  // projected errors and decisions shown describe the pixels actually drawn.
  useEffect(() => {
    const fit = () => dispatch({ type: "viewport", availableHeight: availableViewportHeight() });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setScissorTest(true);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(evidence.view.verticalFovDegrees, 1, 0.05, 200);

    const position = new THREE.Float32BufferAttribute(evidence.positions, 3);
    const normal = new THREE.Float32BufferAttribute(evidence.normals, 3);
    const geometries = evidence.levels.map((level) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", position);
      geometry.setAttribute("normal", normal);
      geometry.setIndex(level.indices);
      return geometry;
    });
    const surfaceMaterial = new THREE.MeshStandardMaterial({
      color: 0x9fb4d8,
      roughness: 0.62,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const wireMaterial = new THREE.MeshBasicMaterial({
      color: 0xffc56b,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
    const surface = new THREE.Mesh(geometries[0], surfaceMaterial);
    const wire = new THREE.Mesh(geometries[0], wireMaterial);
    scene.add(surface, wire);
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(3, 4, 5);
    const rim = new THREE.DirectionalLight(0x9bbcff, 1.2);
    rim.position.set(-4, 1, -2);
    scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.35));

    // Orbit angles are presentation only; the authoritative distance lives in React state.
    const orbit = { yaw: 0.6, pitch: 0.35 };
    let drag: { id: number; x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      orbit.yaw -= (event.clientX - drag.x) * 0.008;
      orbit.pitch = THREE.MathUtils.clamp(
        orbit.pitch + (event.clientY - drag.y) * 0.008,
        -1.4,
        1.4,
      );
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (drag?.id === event.pointerId) drag = null;
    };
    // Accumulate sub-step wheel deltas so trackpads can cross grid samples.
    let wheelDistance = viewRef.current.distance;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const shown = viewRef.current.distance;
      const base = Math.abs(wheelDistance - shown) < range.step ? wheelDistance : shown;
      wheelDistance = THREE.MathUtils.clamp(
        base * Math.exp(event.deltaY * 0.0015),
        range.min,
        range.max,
      );
      dispatch({ type: "distance", distance: wheelDistance });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const current = viewRef.current.distance;
      const fast = event.shiftKey ? 10 : 1;
      if (event.key === "+" || event.key === "=")
        dispatch({ type: "distance", distance: current - range.step * fast });
      else if (event.key === "-")
        dispatch({ type: "distance", distance: current + range.step * fast });
      else if (event.key === "ArrowLeft") orbit.yaw += 0.1;
      else if (event.key === "ArrowRight") orbit.yaw -= 0.1;
      else if (event.key === "ArrowUp") orbit.pitch = Math.min(1.4, orbit.pitch + 0.1);
      else if (event.key === "ArrowDown") orbit.pitch = Math.max(-1.4, orbit.pitch - 0.1);
      else return;
      event.preventDefault();
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("keydown", onKeyDown);

    const resize = () =>
      renderer.setSize(Math.max(canvas.clientWidth, 1), Math.max(canvas.clientHeight, 1), false);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const drawPane = (level: number, x: number, width: number, height: number) => {
      surface.geometry = geometries[level];
      wire.geometry = geometries[level];
      renderer.setViewport(x, 0, width, height);
      renderer.setScissor(x, 0, width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };

    let frame = 0;
    const render = () => {
      const view = viewRef.current;
      const size = renderer.getSize(new THREE.Vector2());
      camera.position.setFromSphericalCoords(view.distance, Math.PI / 2 - orbit.pitch, orbit.yaw);
      camera.lookAt(0, 0, 0);
      wire.visible = view.wireframe;
      const drawn = view.compare ? [0, view.level] : [view.level];
      if (view.compare) {
        const half = Math.floor(size.x / 2);
        drawPane(0, 0, half, size.y);
        drawPane(view.level, half, size.x - half, size.y);
      } else {
        drawPane(view.level, 0, size.x, size.y);
      }
      // Browser evidence: which index buffers and camera distance the GPU actually drew.
      const evidenceText = `${drawn.join(",")}@${view.distance}`;
      if (canvas.dataset.rendered !== evidenceText) canvas.dataset.rendered = evidenceText;
      const drawnHeight = String(canvas.clientHeight);
      if (canvas.dataset.drawnHeight !== drawnHeight) canvas.dataset.drawnHeight = drawnHeight;
      frame = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKeyDown);
      geometries.forEach((geometry) => geometry.dispose());
      surfaceMaterial.dispose();
      wireMaterial.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <Lab
      id="lod-lab-heading"
      title="Displaced sphere"
      controlsLabel="LOD inspector"
      viewport={
        <>
          <Viewport hint="Drag to turn the view. The mouse wheel and Camera distance move it closer or away.">
            <canvas
              ref={canvasRef}
              className={cn(
                viewportClass,
                "box-content h-auto w-[calc(100%-2px)] touch-pan-y sm:h-auto",
              )}
              tabIndex={0}
              style={{ height: state.viewportHeight }}
              data-evidence-height={state.viewportHeight}
              aria-label={`Displaced sphere at distance ${distance}, showing LOD ${state.shownLevel}. Drag to orbit, scroll or press plus and minus to change distance.`}
            />
          </Viewport>
          {compare ? (
            <p className="flex justify-between text-sm text-muted-foreground">
              <span>Source L0</span>
              <span>Shown L{state.shownLevel}</span>
            </p>
          ) : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Level</TableHead>
                <TableHead>Triangles</TableHead>
                <TableHead>Error (object units)</TableHead>
                <TableHead>Error on screen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {evidence.levels.map((level) => (
                <TableRow
                  key={level.level}
                  aria-current={level.level === state.shownLevel || undefined}
                  className="tabular-nums aria-[current=true]:bg-muted"
                >
                  <TableCell>
                    L{level.level}
                    {level.level === state.decision.idealLevel ? " (ideal)" : ""}
                  </TableCell>
                  <TableCell>{level.triangleCount}</TableCell>
                  <TableCell>{level.geometricError.toFixed(4)}</TableCell>
                  <TableCell>{formatPixels(projected[level.level])} px</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      }
      controls={
        <>
          <PrecisionRange
            label="Camera distance"
            value={distance}
            min={range.min}
            max={range.max}
            step={range.step}
            onChange={(next) => dispatch({ type: "distance", distance: next })}
          />
          <Facts
            facts={[
              { label: "Shown", value: `L${state.shownLevel}, ${shown.triangleCount} triangles` },
              {
                label: "Policy",
                value:
                  state.overrideLevel === null
                    ? `${state.decision.reason}, ideal L${state.decision.idealLevel}`
                    : `override, policy says L${state.decision.level}`,
              },
              {
                label: "Error on screen",
                value: `${formatPixels(projected[state.shownLevel])} of ${state.maxPixelError} px`,
              },
            ]}
          />
          <Choice
            label="Pixel budget"
            value={state.maxPixelError}
            options={budgets.map((budget) => ({ value: budget, label: `${budget} px` }))}
            onChange={(maxPixelError) => dispatch({ type: "policy", maxPixelError })}
          />
          <Choice
            label="Hysteresis band"
            value={state.hysteresisPercent}
            options={hysteresisOptions.map((percent) => ({
              value: percent,
              label: `±${percent}%`,
            }))}
            onChange={(hysteresisPercent) => dispatch({ type: "policy", hysteresisPercent })}
          />
          <Choice
            label="Level"
            value={state.overrideLevel ?? "auto"}
            options={[
              { value: "auto" as number | "auto", label: "Auto" },
              ...evidence.levels.map((level) => ({ value: level.level, label: `L${level.level}` })),
            ]}
            onChange={(level) =>
              dispatch({ type: "override", level: level === "auto" ? null : level })
            }
          />
          <div>
            <Check label="Wireframe" checked={wireframe} onChange={setWireframe} />
            <Check label="Split with source" checked={compare} onChange={setCompare} />
          </div>
          <SwitchList
            label="Moving away"
            switches={policy.outboundSwitches}
            onJump={(next) => dispatch({ type: "distance", distance: next })}
          />
          <SwitchList
            label="Moving closer"
            switches={policy.inboundSwitches}
            onJump={(next) => dispatch({ type: "distance", distance: next })}
          />
          <Note title="Computed in Rust">
            <p>
              <code>three-d-lod</code> made the levels ({evidence.simplifierId}) and every decision,
              in steps of {range.step} for a {state.viewportHeight} px tall view of{" "}
              {evidence.view.verticalFovDegrees}°. Tables exist for{" "}
              {viewportHeights(evidence).join(", ")} px.
            </p>
          </Note>
        </>
      }
    />
  );
}
