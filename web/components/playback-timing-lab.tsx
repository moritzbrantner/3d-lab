"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PrecisionRange } from "./PrecisionRange";
import { disposeRenderableResources, viewportGrid } from "@/lib/three-resources";
import {
  advancePreviewWallSeconds,
  findScenario,
  lookupTimingFrame,
  partitionFinals,
  playbackTimingEvidence as evidence,
  transitionDurations,
  type PlaybackDirectionId,
  type PlaybackModeId,
  type Pose,
  type TimingSettings,
  type TransitionCurveId,
} from "@/lib/playback-timing";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Check, Choice, Facts, Lab, Pick, viewportClass } from "./lab";
import { ORBIT_HINT, Viewport, createRenderer, letTouchScroll } from "./viewport";

const ELAPSED_COLOR = 0x79a9ff;
const FIXED_STEP_COLOR = 0xffa45c;

type Viewport = {
  render: () => void;
  elapsed: THREE.Group;
  fixedStep: THREE.Group;
  path: THREE.Line;
  fixedStepPath: THREE.Line;
  trail: THREE.Points;
};

function marker(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.2), material);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.26, 16), material);
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = 0.38;
  group.add(body, nose);
  return group;
}

function applyPose(object: THREE.Object3D, pose: Pose) {
  object.position.set(...pose.translation);
  object.quaternion.set(...pose.rotation);
}

/** Translations of every Rust frame as xyz triples (pose layout: t xyz, q xyzw). */
function translations(flatPoses: number[]): Float32Array {
  const frames = flatPoses.length / 7;
  const positions = new Float32Array(frames * 3);
  for (let frame = 0; frame < frames; frame += 1) {
    positions.set(flatPoses.slice(frame * 7, frame * 7 + 3), frame * 3);
  }
  return positions;
}

function setPositions(geometry: THREE.BufferGeometry, positions: Float32Array) {
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
}

const format = (value: number, digits = 4) => value.toFixed(digits);

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

export function PlaybackTimingLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<Viewport | null>(null);
  const [settings, setSettings] = useState<TimingSettings>({
    view: "playback",
    scenario: "uneven",
    mode: "loop",
    direction: "forward",
    transitionSeconds: 1.5,
    curve: "smoothstep",
  });
  const [wallSeconds, setWallSeconds] = useState(0.8);
  const [playing, setPlaying] = useState(false);
  const [showFixedStep, setShowFixedStep] = useState(true);

  const total = evidence.wallSeconds;
  const scenario = findScenario(evidence, settings.scenario);
  const frame = useMemo(
    () => lookupTimingFrame(evidence, settings, wallSeconds),
    [settings, wallSeconds],
  );
  const finals = useMemo(() => partitionFinals(evidence, settings), [settings]);
  const patch = (next: Partial<TimingSettings>) =>
    setSettings((current) => ({ ...current, ...next }));
  const seek = (seconds: number) => setWallSeconds(Math.min(total, Math.max(0, seconds)));
  const stepFrame = (offset: number) => {
    setPlaying(false);
    const target = Math.min(scenario.wallSeconds.length - 1, Math.max(0, frame.frame + offset));
    seek(scenario.wallSeconds[target]);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0.2, 5.4);
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 0, 0);
    letTouchScroll(canvas);
    controls.update();

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(2, 3, 4);
    scene.add(key);
    const grid = viewportGrid(4, 8);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.4;
    scene.add(grid);

    const elapsed = marker(
      new THREE.MeshStandardMaterial({ color: ELAPSED_COLOR, roughness: 0.45 }),
    );
    const fixedStep = marker(
      new THREE.MeshBasicMaterial({ color: FIXED_STEP_COLOR, wireframe: true }),
    );
    const path = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: ELAPSED_COLOR, transparent: true, opacity: 0.3 }),
    );
    const fixedStepPath = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: FIXED_STEP_COLOR, transparent: true, opacity: 0.25 }),
    );
    const trail = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ color: 0x8fa3c4, size: 5, sizeAttenuation: false }),
    );
    scene.add(path, fixedStepPath, trail, elapsed, fixedStep);

    const render = () => renderer.render(scene, camera);
    controls.addEventListener("change", render);
    const resize = () => {
      const width = Math.max(canvas.clientWidth, 1);
      const height = Math.max(canvas.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    viewportRef.current = { render, elapsed, fixedStep, path, fixedStepPath, trail };
    resize();

    return () => {
      viewportRef.current = null;
      observer.disconnect();
      controls.removeEventListener("change", render);
      controls.dispose();
      disposeRenderableResources(scene);
      renderer.dispose();
    };
  }, []);

  // Rebuild the Rust frame paths when the selected series changes.
  const { posePath, fixedStepPosePath } = frame;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const positions = translations(posePath);
    setPositions(viewport.path.geometry, positions);
    setPositions(viewport.trail.geometry, positions);
    setPositions(viewport.fixedStepPath.geometry, translations(fixedStepPosePath));
  }, [posePath, fixedStepPosePath]);

  // Present the looked-up Rust frame.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    applyPose(viewport.elapsed, frame.pose);
    applyPose(viewport.fixedStep, frame.fixedStepPose);
    viewport.fixedStep.visible = showFixedStep;
    viewport.fixedStepPath.visible = showFixedStep;
    viewport.trail.geometry.setDrawRange(0, frame.frame + 1);
    viewport.render();
  }, [frame, showFixedStep]);

  // Real-time preview: advance the lab's wall clock by measured browser time.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      const delta = (now - last) / 1000;
      last = now;
      setWallSeconds((current) => advancePreviewWallSeconds(current, delta, total));
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, total]);

  const scrubFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    seek(((event.clientX - bounds.left) / Math.max(bounds.width, 1)) * total);
  };
  const onTimelineKey = (event: KeyboardEvent<SVGSVGElement>) => {
    const offset = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    stepFrame(offset);
  };

  const finalLabel = settings.view === "playback" ? "clip time (s)" : "blend weight";

  return (
    <Lab
      id="playback-timing-heading"
      title="Same wall time, different frames"
      controlsLabel="Playback timing inspector"
      viewport={
        <>
          <Viewport hint={ORBIT_HINT}>
            <canvas
              ref={canvasRef}
              className={viewportClass}
              aria-label="Rust-sampled clip pose for the presented frame beside the fixed-step pose; drag to orbit"
            />
          </Viewport>
          <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <li className="flex items-center gap-2">
              <i
                aria-hidden="true"
                className="size-3 rounded-full"
                style={{ background: hex(ELAPSED_COLOR) }}
              />
              Elapsed time (Rust)
            </li>
            <li className="flex items-center gap-2">
              <i
                aria-hidden="true"
                className="size-3 rounded-full border-2"
                style={{ borderColor: hex(FIXED_STEP_COLOR) }}
              />
              Fixed 1/60 s per frame (wrong on purpose)
            </li>
          </ul>
          <svg
            className="h-10 w-full cursor-ew-resize touch-none rounded-md border border-border bg-muted/40 text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            viewBox="0 0 1000 36"
            preserveAspectRatio="none"
            role="slider"
            tabIndex={0}
            aria-label="Wall time; each tick is one presented frame"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={wallSeconds}
            aria-valuetext={`${format(wallSeconds, 3)} s, frame ${frame.frame}`}
            onKeyDown={onTimelineKey}
            onPointerDown={(event) => {
              setPlaying(false);
              event.currentTarget.setPointerCapture(event.pointerId);
              scrubFromPointer(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) scrubFromPointer(event);
            }}
          >
            {scenario.wallSeconds.map((wall, index) => (
              <line
                key={index}
                x1={(wall / total) * 1000}
                x2={(wall / total) * 1000}
                y1={index === frame.frame ? 2 : 12}
                y2={34}
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
                strokeWidth={index === frame.frame ? 2 : 1}
                opacity={index === frame.frame ? 1 : 0.35}
              />
            ))}
            <line
              x1={(wallSeconds / total) * 1000}
              x2={(wallSeconds / total) * 1000}
              y1={0}
              y2={36}
              stroke={hex(ELAPSED_COLOR)}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="icon"
              variant="outline"
              onClick={() => stepFrame(-1)}
              aria-label="Previous presented frame"
            >
              <ChevronLeftIcon />
            </Button>
            <Button onClick={() => setPlaying((value) => !value)}>
              {playing ? "Pause" : "Play"}
            </Button>
            <Button
              size="icon"
              variant="outline"
              onClick={() => stepFrame(1)}
              aria-label="Next presented frame"
            >
              <ChevronRightIcon />
            </Button>
            <span className="ml-3">
              <Check
                label="Show the fixed step"
                checked={showFixedStep}
                onChange={setShowFixedStep}
              />
            </span>
          </div>
          <Table>
            <TableCaption>
              Both clocks after {total} s, {finalLabel}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Frames</TableHead>
                <TableHead scope="col">Elapsed time</TableHead>
                <TableHead scope="col">Fixed step</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {finals.map((final) => (
                <TableRow
                  key={final.scenario.id}
                  aria-current={final.scenario.id === settings.scenario || undefined}
                  className="tabular-nums aria-[current=true]:bg-muted"
                >
                  <TableHead scope="row">{final.scenario.label}</TableHead>
                  <TableCell>{format(final.elapsed)}</TableCell>
                  <TableCell>{format(final.fixedStep)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      }
      controls={
        <>
          <Choice
            label="View"
            value={settings.view}
            options={[
              { value: "playback", label: "Clip playback" },
              { value: "crossfade", label: "Cross-fade" },
            ]}
            onChange={(view) => patch({ view })}
          />
          <Pick
            label="Frame partition"
            value={settings.scenario}
            onChange={(event) => patch({ scenario: event.target.value })}
          >
            {evidence.scenarios.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} ({option.deltaSeconds.length} frames)
              </option>
            ))}
          </Pick>
          {settings.view === "playback" ? (
            <>
              <Choice<PlaybackModeId>
                label="Mode"
                value={settings.mode}
                options={[
                  { value: "clamp", label: "Clamp" },
                  { value: "loop", label: "Loop" },
                ]}
                onChange={(mode) => patch({ mode })}
              />
              <Choice<PlaybackDirectionId>
                label="Direction"
                value={settings.direction}
                options={[
                  { value: "forward", label: "Forward" },
                  { value: "reverse", label: "Reverse" },
                ]}
                onChange={(direction) => patch({ direction })}
              />
            </>
          ) : (
            <>
              <Choice<number>
                label="Transition"
                value={settings.transitionSeconds}
                options={transitionDurations(evidence).map((seconds) => ({
                  value: seconds,
                  label: `${seconds} s`,
                }))}
                onChange={(transitionSeconds) => patch({ transitionSeconds })}
              />
              <Choice<TransitionCurveId>
                label="Curve"
                value={settings.curve}
                options={[
                  { value: "linear", label: "Linear" },
                  { value: "smoothstep", label: "Smoothstep" },
                ]}
                onChange={(curve) => patch({ curve })}
              />
            </>
          )}
          <PrecisionRange
            label="Wall time"
            unit="s"
            value={Number(format(wallSeconds, 4))}
            min={0}
            max={total}
            step={0.01}
            onEditStart={() => setPlaying(false)}
            onChange={seek}
          />
          <Facts
            facts={[
              { label: "Presented frame", value: `${frame.frame} of ${frame.frameCount - 1}` },
              { label: "Presented at", value: `${format(frame.presentedAtSeconds)} s` },
              {
                label: "Time since last frame",
                value: `${format(frame.deltaSeconds * 1000, 2)} ms`,
              },
            ]}
          />
          <Facts
            title="Elapsed time / fixed step"
            facts={frame.readouts.map((readout) => ({
              label: readout.label,
              value: `${format(readout.elapsed)} / ${format(readout.fixedStep)}`,
            }))}
          />
          <p className="text-sm leading-6 text-muted-foreground">
            All values come from the Rust crate{" "}
            <code className="font-mono text-xs">three-d-playback</code>.
          </p>
        </>
      }
    />
  );
}
