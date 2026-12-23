import { expect, test } from "bun:test";
import { transition } from "xstate";

import { type State, addressOf, addresses, events, machine } from "../journeys/model";
import { name, planJourneys, start } from "../journeys/plan";

test("the journeys reach every address and use every action", () => {
  const { journeys, covered } = planJourneys();
  const reached = new Set<string>();
  for (const journey of journeys) {
    let state: State = start;
    for (const event of journey) {
      state = transition(machine, state, event)[0];
      reached.add(addressOf(state));
    }
  }
  expect([...reached].sort()).toEqual(Object.keys(addresses).sort());
  for (const event of events) expect(covered).toContain(name(event));
  expect(journeys.length).toBeLessThan(12);
});
