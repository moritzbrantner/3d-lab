"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { PrecisionRange } from "./PrecisionRange";
import type { TeachingPose } from "@/lib/skeletal-animation";
import { TEACHING_CLIP_DURATION } from "@/lib/skeletal-animation";
import {
  EDITABLE_WEIGHT_ROW,
  filterJointTree,
  formatVec,
  frameToTime,
  jointCssColor,
  jointTransforms,
  keyframeSegment,
  navigateJointTree,
  playbackRangeBounds,
  setRangeEnd,
  setRangeStart,
  summarizeJointInfluence,
  TEACHING_CLIP_FPS,
  TEACHING_CLIP_INFO,
  TEACHING_JOINTS,
  teachingVertices,
  timeToFrame,
  weightForJoint,
  WEIGHT_MODES,
  type PlaybackRangeState,
  type TreeKey,
  type WeightMode,
} from "@/lib/skeletal-animation-inspection";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Input } from "@moritzbrantner/ui/components/stable/input";
import { Label } from "@moritzbrantner/ui/components/stable/label";
import { RadioGroup, RadioGroupItem } from "@moritzbrantner/ui/components/stable/radio-group";
import { Check, Facts, Pick } from "./lab";

const TREE_KEYS: readonly string[] = [
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
];
const CLIP_FRAMES = Math.round(TEACHING_CLIP_DURATION * TEACHING_CLIP_FPS);

export type InspectorSelection = {
  selectedJoint: number;
  selectedVertex: number;
  weightMode: WeightMode;
  middleWeight: number;
};

export type PlaybackControlsProps = {
  time: number;
  playing: boolean;
  loop: boolean;
  range: PlaybackRangeState;
  onToggle: () => void;
  onScrub: (time: number) => void;
  onLoop: (loop: boolean) => void;
  onRange: (range: PlaybackRangeState) => void;
};

/** Exact clip time, frame, playback range and loop controls shown under the viewport. */
export function InspectPlaybackControls({
  time,
  playing,
  loop,
  range,
  onToggle,
  onScrub,
  onLoop,
  onRange,
}: PlaybackControlsProps) {
  const bounds = playbackRangeBounds(range);
  return (
    <div className="grid gap-5 sm:grid-cols-2" role="group" aria-label="Clip playback">
      <div className="flex items-center gap-6 sm:col-span-2">
        <Button onClick={onToggle} aria-pressed={playing}>
          {playing ? "Pause clip" : "Play clip"}
        </Button>
        <Check label="Loop" checked={loop} onChange={onLoop} />
      </div>
      <PrecisionRange
        label="Clip time"
        value={time}
        min={0}
        max={TEACHING_CLIP_DURATION}
        step={0.01}
        unit="s"
        disabled={playing}
        onChange={onScrub}
      />
      <PrecisionRange
        label="Frame"
        value={timeToFrame(time)}
        min={0}
        max={CLIP_FRAMES}
        step={1}
        integer
        disabled={playing}
        onChange={(frame) => onScrub(frameToTime(frame))}
      />
      <PrecisionRange
        label="Range start"
        value={range.start}
        min={bounds.start.min}
        max={bounds.start.max}
        step={0.01}
        unit="s"
        onChange={(start) => onRange(setRangeStart(range, start))}
      />
      <PrecisionRange
        label="Range end"
        value={range.end}
        min={bounds.end.min}
        max={bounds.end.max}
        step={0.01}
        unit="s"
        onChange={(end) => onRange(setRangeEnd(range, end))}
      />
    </div>
  );
}

type InspectorProps = InspectorSelection & {
  pose: TeachingPose;
  time: number;
  loop: boolean;
  range: PlaybackRangeState;
  onSelectJoint: (joint: number) => void;
  onSelectVertex: (vertex: number) => void;
  onWeightMode: (mode: WeightMode) => void;
  onMiddleWeight: (weight: number) => void;
};

/** Compact inspector: hierarchy, exact transforms, clip info and skin weights for the picked joint/vertex. */
export function SkeletalInspector(props: InspectorProps) {
  const { pose, time, loop, range, selectedJoint, selectedVertex, weightMode, middleWeight } =
    props;
  const searchId = useId();
  const [query, setQuery] = useState("");
  const itemRefs = useRef(new Map<number, HTMLLIElement | null>());
  const rows = useMemo(() => filterJointTree(TEACHING_JOINTS, query), [query]);
  const transforms = useMemo(() => jointTransforms(pose), [pose]);
  const vertices = useMemo(() => teachingVertices(middleWeight), [middleWeight]);
  const joint = transforms[selectedJoint];
  const vertex = vertices[selectedVertex];
  const influence = useMemo(
    () => summarizeJointInfluence(vertices, selectedJoint),
    [vertices, selectedJoint],
  );
  const tabStop = rows.some((row) => row.index === selectedJoint) ? selectedJoint : rows[0]?.index;

  const focusJoint = (index: number) => {
    props.onSelectJoint(index);
    itemRefs.current.get(index)?.focus();
  };
  const onTreeKey = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      props.onSelectJoint(index);
      return;
    }
    if (!TREE_KEYS.includes(event.key)) return;
    event.preventDefault();
    focusJoint(navigateJointTree(rows, index, event.key as TreeKey));
  };

  return (
    <div className="grid gap-6">
      <section aria-labelledby={`${searchId}-hierarchy`} className="grid gap-2">
        <h3 id={`${searchId}-hierarchy`} className="text-sm font-medium">
          Joints
        </h3>
        <Input
          id={searchId}
          type="search"
          value={query}
          placeholder="Search joints"
          aria-label="Search joints"
          aria-controls={`${searchId}-tree`}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && rows[0]) {
              event.preventDefault();
              props.onSelectJoint((rows.find((row) => row.matches) ?? rows[0]).index);
            } else if (event.key === "ArrowDown" && rows.length > 0) {
              event.preventDefault();
              itemRefs.current.get(tabStop ?? rows[0].index)?.focus();
            } else if (event.key === "Escape") {
              setQuery("");
            }
          }}
        />
        <ul
          id={`${searchId}-tree`}
          role="tree"
          aria-label="Joint hierarchy"
          className="grid gap-0.5"
        >
          {rows.map((row) => (
            <li
              key={row.index}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-selected={row.index === selectedJoint}
              aria-expanded={row.hasChildren ? true : undefined}
              ref={(element) => {
                itemRefs.current.set(row.index, element);
              }}
              tabIndex={row.index === tabStop ? 0 : -1}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-selected:bg-muted aria-selected:font-medium"
              style={{ paddingLeft: `${0.5 + row.depth * 1.1}rem`, opacity: row.matches ? 1 : 0.6 }}
              onClick={() => props.onSelectJoint(row.index)}
              onKeyDown={(event) => onTreeKey(event, row.index)}
            >
              <i
                className="size-2.5 rounded-full"
                style={{ background: jointCssColor(row.index) }}
                aria-hidden="true"
              />
              {row.name}
              <span className="ml-auto text-xs text-muted-foreground">#{row.index}</span>
            </li>
          ))}
        </ul>
        {rows.length === 0 && (
          <p role="status" className="text-sm text-muted-foreground">
            No joint matches “{query}”.
          </p>
        )}
      </section>

      <Facts
        title={`${joint.name} transform`}
        facts={[
          {
            readout: "local-position",
            label: "Local position",
            value: formatVec(joint.local.position, 3),
          },
          {
            readout: "local-rotation",
            label: "Local rotation (°)",
            value: formatVec(joint.local.rotationDegrees, 2),
          },
          {
            readout: "model-position",
            label: "Model position",
            value: formatVec(joint.model.position, 3),
          },
          {
            readout: "model-rotation",
            label: "Model rotation (°)",
            value: formatVec(joint.model.rotationDegrees, 2),
          },
        ]}
      />

      <Facts
        title="Clip"
        facts={[
          { readout: "clip", label: "Name", value: TEACHING_CLIP_INFO.name },
          { readout: "source", label: "Source", value: TEACHING_CLIP_INFO.source },
          {
            readout: "duration",
            label: "Length",
            value: `${TEACHING_CLIP_INFO.duration.toFixed(2)} s, ${CLIP_FRAMES} frames at ${TEACHING_CLIP_INFO.fps} fps`,
          },
          {
            readout: "keyframes",
            label: "Keyframes",
            value: `${TEACHING_CLIP_INFO.keyframeTimes.join(", ")} s, segment ${keyframeSegment(time)}`,
          },
          {
            readout: "interpolation",
            label: "Interpolation",
            value: TEACHING_CLIP_INFO.interpolation,
          },
          { readout: "loop", label: "Playback", value: loop ? "loop" : "play once" },
          {
            readout: "range",
            label: "Range",
            value: `${range.start.toFixed(3)} to ${range.end.toFixed(3)} s`,
          },
          {
            readout: "time",
            label: "Time",
            value: `${time.toFixed(3)} s, frame ${timeToFrame(time)} / ${CLIP_FRAMES}`,
          },
        ]}
      />

      <section aria-label="Skin weights" className="grid gap-3">
        <h3 className="text-sm font-medium">Skin weights</h3>
        <RadioGroup
          aria-label="Weight visualization"
          className="gap-0"
          value={weightMode}
          onValueChange={(mode) => props.onWeightMode(mode as WeightMode)}
        >
          {WEIGHT_MODES.map((mode) => (
            <div key={mode.id} className="flex min-h-10 items-center gap-2">
              <RadioGroupItem id={`${searchId}-${mode.id}`} value={mode.id} />
              <Label htmlFor={`${searchId}-${mode.id}`} className="flex-1 cursor-pointer">
                {mode.label}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {weightMode === "selected" && (
          <div
            role="img"
            className="flex items-center gap-2 font-mono text-xs"
            aria-label={`${joint.name} weight, 0 to 100 percent`}
          >
            0%
            <i className="h-2 flex-1 rounded-full bg-linear-to-r from-[#1b2638] to-[#ffc247]" />
            100%
          </div>
        )}
        <p className="text-sm leading-6 text-muted-foreground" data-readout="joint-influence">
          {joint.name} moves {influence.vertexCount} of {vertices.length} vertices,{" "}
          {influence.fullyWeighted} of them alone.
        </p>
        <Pick
          label="Inspected vertex"
          value={selectedVertex}
          onChange={(event) => props.onSelectVertex(Number(event.currentTarget.value))}
        >
          {vertices.map((entry) => (
            <option key={entry.index} value={entry.index}>
              v{entry.index}, y {entry.position[1].toFixed(2)}
            </option>
          ))}
        </Pick>
        <Facts
          facts={[
            {
              readout: "vertex-bind",
              label: "Bind position",
              value: formatVec(vertex.position, 3),
            },
            ...TEACHING_JOINTS.map((entry) => ({
              readout: `weight-${entry.index}`,
              label: `${entry.name} weight`,
              value: `${(weightForJoint(vertex, entry.index) * 100).toFixed(1)}%`,
            })),
            {
              readout: "weight-sum",
              label: "Sum",
              value: `${(vertex.weights.reduce((sum, weight) => sum + weight, 0) * 100).toFixed(1)}%`,
            },
          ]}
        />
        {vertex.row === EDITABLE_WEIGHT_ROW && (
          <PrecisionRange
            label="Elbow weight (authored vertex)"
            value={middleWeight * 100}
            min={0}
            max={100}
            step={1}
            unit="%"
            onChange={(percent) => props.onMiddleWeight(percent / 100)}
          />
        )}
      </section>
    </div>
  );
}
