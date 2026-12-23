import { type SnapshotFrom, setup } from "xstate";

/**
 * What a visitor can do and what they must then see, written by hand. It imports
 * nothing from the site, so a wrong page cannot make its own expectation wrong.
 */

type Shown = {
  heading: string;
  /** Title of the lesson the page shows. */
  lesson?: string;
  /** Pressed workload and the start of the last table row. */
  benchmark?: [pressed: string, ...last: string[]];
  /** The experiment of the page can be changed, and with "undo" also changed back. */
  try?: "once" | "undo";
};

const lesson = (lesson: string): Shown => ({
  heading: "What a 3D renderer works with",
  lesson,
});
const benchmarks = (...benchmark: [string, ...string[]]): Shown => ({
  heading: "What an edit or a frame costs",
  benchmark,
  try: "once",
});

/** Every address in the site. */
export const addresses: Record<string, Shown> = {
  "/": lesson("Coordinate systems"),
  "/?lesson=vertices": lesson("Vertices"),
  "/?lesson=indexed-meshes": lesson("Indexed meshes"),
  "/?lesson=normals": lesson("Normals"),
  "/?lesson=lighting": lesson("Lighting"),
  "/?lesson=uvs": lesson("UV coordinates"),
  "/?lesson=procedural": lesson("Subdivision & procedural meshes"),
  "/?lesson=keyframes": lesson("Keyframes, interpolation & clips"),
  "/?lesson=skinning": lesson("Skeletons & skinning"),
  "/?lesson=gltf-animation": lesson("Minimal glTF animation"),
  "/editor/": { heading: "Edit a scene down to its vertices", try: "undo" },
  "/materials-textures/": { heading: "One mesh, many surfaces", try: "undo" },
  "/normal-mapping/": { heading: "Detail without geometry", try: "undo" },
  "/model-pipeline/": { heading: "What is inside a glTF file", try: "once" },
  "/lod/": { heading: "Spend triangles where you can see them", try: "once" },
  "/skeletal-animation/": { heading: "From joints to a moving body", try: "undo" },
  "/animation-timing/": { heading: "Advance clips by time, not by frames", try: "once" },
  "/renderer-comparison/": { heading: "The same draw at three levels" },
  "/renderer-performance/": { heading: "How much work the renderer repeats", try: "once" },
  "/topology-performance/": { heading: "What a mesh edit costs to draw", try: "once" },
  "/benchmarks/": benchmarks("Editing a mesh", "18,432", "49", "2,602,501", "18,669"),
  "/benchmarks/?workload=uploads": benchmarks(
    "Sending it to the GPU",
    "18,432",
    "49",
    "4,495,992",
    "53,139",
  ),
  "/benchmarks/?workload=crowd": benchmarks(
    "Level of detail",
    "40",
    "52,992,000",
    "11,690,846",
    "338",
    "450",
  ),
};

export type Event =
  /** A link in the page header, reachable from everywhere. */
  | { type: "OPEN"; link: string; to: string }
  /** A link inside a page. */
  | { type: "FOLLOW"; from: string; link: string; to: string }
  /** An address from a bookmark or a friend. */
  | { type: "ENTER"; to: string }
  | { type: "LESSON"; title: string; to: string }
  | { type: "WORKLOAD"; button: string; to: string }
  | { type: "TRY" | "UNDO" | "BACK" | "FORWARD" | "RELOAD" };

const choose = (id: string): Event => {
  const to = id ? `/?lesson=${id}` : "/";
  return { type: "LESSON", title: addresses[to].lesson!, to };
};
const more = (id: string, link: string, to: string): Event => ({
  type: "FOLLOW",
  from: `/?lesson=${id}`,
  link,
  to,
});

export const events: Event[] = [
  { type: "TRY" },
  { type: "UNDO" },
  choose(""),
  choose("vertices"),
  choose("indexed-meshes"),
  choose("normals"),
  choose("lighting"),
  choose("uvs"),
  choose("procedural"),
  choose("keyframes"),
  choose("skinning"),
  choose("gltf-animation"),
  more("indexed-meshes", "Edit a mesh in the editor", "/editor/"),
  more("normals", "Add detail with a normal map", "/normal-mapping/"),
  more("lighting", "Change metal and roughness", "/materials-textures/"),
  more("uvs", "Tile and wrap a texture", "/materials-textures/"),
  more("procedural", "Let the distance pick the triangle count", "/lod/"),
  more("keyframes", "Play a clip at uneven frame rates", "/animation-timing/"),
  more("skinning", "Inspect a skinned character", "/skeletal-animation/"),
  more("gltf-animation", "Follow the references in a glTF file", "/model-pipeline/"),
  {
    type: "FOLLOW",
    from: "/renderer-comparison/",
    link: "object and resource reuse",
    to: "/renderer-performance/",
  },
  {
    type: "FOLLOW",
    from: "/renderer-comparison/",
    link: "topology edits",
    to: "/topology-performance/",
  },
  { type: "WORKLOAD", button: "Editing a mesh", to: "/benchmarks/" },
  { type: "WORKLOAD", button: "Sending it to the GPU", to: "/benchmarks/?workload=uploads" },
  { type: "WORKLOAD", button: "Level of detail", to: "/benchmarks/?workload=crowd" },
  { type: "OPEN", link: "Lessons", to: "/" },
  { type: "OPEN", link: "Editor", to: "/editor/" },
  { type: "OPEN", link: "Materials", to: "/materials-textures/" },
  { type: "OPEN", link: "Normal maps", to: "/normal-mapping/" },
  { type: "OPEN", link: "Model files", to: "/model-pipeline/" },
  { type: "OPEN", link: "Level of detail", to: "/lod/" },
  { type: "OPEN", link: "Skeletons", to: "/skeletal-animation/" },
  { type: "OPEN", link: "Timing", to: "/animation-timing/" },
  { type: "OPEN", link: "Renderers", to: "/renderer-comparison/" },
  { type: "OPEN", link: "Benchmarks", to: "/benchmarks/" },
  { type: "ENTER", to: "/?lesson=normals" },
  { type: "ENTER", to: "/benchmarks/?workload=crowd" },
  { type: "BACK" },
  { type: "FORWARD" },
  { type: "RELOAD" },
];

/** Longest history the model follows. */
export const depth = 4;

type Context = {
  history: string[];
  at: number;
  /** The experiment of the page was changed. It starts fresh on every visit. */
  used: boolean;
};
const address = ({ history, at }: Context) => history[at];
const shown = (context: Context) => addresses[address(context)];
const page = (to: string) => to.split("?")[0];

const arrive = (context: Context, at: number): Context => ({ ...context, at, used: false });

function visit(context: Context, to: string): Context {
  if (to === address(context)) return context;
  const history = [...context.history.slice(0, context.at + 1), to];
  return arrive({ ...context, history }, history.length - 1);
}

const site = setup({ types: { context: {} as Context, events: {} as Event } });
const move = (next: (context: Context, event: Event) => Context) =>
  site.assign(({ context, event }) => next(context, event));
const follow = move((context, event) => visit(context, "to" in event ? event.to : ""));
const roomFor = (context: Context, to: string) => to === address(context) || context.at + 1 < depth;

export const machine = site.createMachine({
  context: { history: ["/"], at: 0, used: false },
  on: {
    OPEN: { guard: ({ context, event }) => roomFor(context, event.to), actions: follow },
    FOLLOW: {
      guard: ({ context, event }) => address(context) === event.from && roomFor(context, event.to),
      actions: follow,
    },
    ENTER: {
      guard: ({ context, event }) => event.to !== address(context) && context.at + 1 < depth,
      actions: follow,
    },
    LESSON: {
      guard: ({ context, event }) =>
        !!shown(context).lesson && event.to !== address(context) && roomFor(context, event.to),
      actions: follow,
    },
    WORKLOAD: {
      guard: ({ context, event }) =>
        !!shown(context).benchmark && event.to !== address(context) && roomFor(context, event.to),
      actions: follow,
    },
    TRY: {
      guard: ({ context }) => !!shown(context).try && !context.used,
      actions: move((context) => ({ ...context, used: true })),
    },
    UNDO: {
      guard: ({ context }) => shown(context).try === "undo" && context.used,
      actions: move((context) => ({ ...context, used: false })),
    },
    BACK: {
      guard: ({ context }) => context.at > 0,
      actions: move((context) => arrive(context, context.at - 1)),
    },
    FORWARD: {
      guard: ({ context }) => context.at + 1 < context.history.length,
      actions: move((context) => arrive(context, context.at + 1)),
    },
    RELOAD: { actions: move((context) => arrive(context, context.at)) },
  },
});

export type State = SnapshotFrom<typeof machine>;
export const addressOf = (state: State) => address(state.context);
export const pageOf = (state: State) => page(addressOf(state));
/** What the visitor sees, without the history behind it. */
export const screenOf = (state: State) => addressOf(state) + (state.context.used ? " used" : "");
/** The link leads to the page the visitor is on, without the query it has now. */
export const dropsQuery = ({ context }: State, to: string) =>
  address(context) !== to && page(address(context)) === page(to);
