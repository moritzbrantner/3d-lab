import { initialTransition, transition } from "xstate";

import {
  type Event,
  type State,
  addressOf,
  depth,
  dropsQuery,
  events,
  machine,
  pageOf,
  screenOf,
} from "./model";

export function name(event: Event): string {
  switch (event.type) {
    case "OPEN":
    case "FOLLOW":
      return `open ${event.link}`;
    case "ENTER":
      return `enter ${event.to}`;
    case "LESSON":
      return `choose ${event.title}`;
    case "WORKLOAD":
      return `show ${event.button}`;
    default:
      return event.type.toLowerCase();
  }
}

/** Moves that lead away look alike from every state of a page, so one of each kind is enough. */
const away: Partial<Record<Event["type"], string>> = {
  OPEN: "leave by the header",
  FOLLOW: "follow a link",
  BACK: "back",
  FORWARD: "forward",
};

/** Goals one step reaches: the action itself, and its kind on this page. */
function covers(state: State, event: Event): string[] {
  const goals = [name(event)];
  const page = pageOf(state);
  if (event.type === "OPEN" && dropsQuery(state, event.to)) goals.push(`${page} | drop the query`);
  else if (event.type in away) goals.push(`${page} | ${away[event.type]}`);
  // Another lesson or workload is another experiment on the same page.
  else if (event.type === "TRY" || event.type === "UNDO")
    goals.push(`${addressOf(state)} | ${name(event)}`);
  else if (event.type === "RELOAD")
    goals.push(`${page} | reload${state.context.used ? " used" : ""}`);
  return goals;
}

const start = initialTransition(machine)[0];

const known = new Map<string, { event: Event; next: State }[]>();
function moves(state: State) {
  const key = JSON.stringify(state.context);
  let found = known.get(key);
  if (!found) {
    found = events
      .filter((event) => state.can(event))
      .map((event) => ({ event, next: transition(machine, state, event)[0] }));
    known.set(key, found);
  }
  return found;
}

/** The search treats histories alike that offer the same moves. */
function position(state: State): string {
  const { at, history } = state.context;
  return `${screenOf(state)} ${at > 0} ${at + 1 < history.length} ${at + 1 < depth}`;
}

function routeToNew(from: State, covered: Set<string>): Event[] | undefined {
  const queue: { state: State; route: Event[] }[] = [{ state: from, route: [] }];
  const visited = new Set([position(from)]);
  for (const { state, route } of queue) {
    for (const { event, next } of moves(state)) {
      if (covers(state, event).some((goal) => !covered.has(goal))) return [...route, event];
      if (visited.has(position(next))) continue;
      visited.add(position(next));
      queue.push({ state: next, route: [...route, event] });
    }
  }
  return undefined;
}

/** Journeys that together do everything possible on every screen at least once. */
export function planJourneys(length = 25): { journeys: Event[][]; covered: Set<string> } {
  const covered = new Set<string>();
  const journeys: Event[][] = [];
  for (;;) {
    let state: State = start;
    const journey: Event[] = [];
    while (journey.length < length) {
      const route = routeToNew(state, covered);
      if (!route) break;
      for (const event of route) {
        for (const goal of covers(state, event)) covered.add(goal);
        state = transition(machine, state, event)[0];
        journey.push(event);
      }
    }
    if (journey.length === 0) return { journeys, covered };
    journeys.push(journey);
  }
}

export { start };
