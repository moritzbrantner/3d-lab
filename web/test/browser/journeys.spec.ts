import { type Page, expect, test } from "@playwright/test";
import { transition } from "xstate";

import { type Event, type State, addressOf, addresses, machine, pageOf } from "../journeys/model";
import { name, planJourneys, start } from "../journeys/plan";

const { journeys } = planJourneys();
const base = process.env.GITHUB_ACTIONS === "true" ? "/3d-lab" : "";
const main = (page: Page) => page.getByRole("main");
const button = (page: Page, label: string | RegExp) =>
  main(page).getByRole("button", { name: label, exact: true }).first();

/** The experiment of each page: how to change it, how to change it back, and what then shows. */
const experiments: Record<
  string,
  {
    change(page: Page): Promise<unknown>;
    undo?(page: Page): Promise<unknown>;
    expect(page: Page, used: boolean, state: State): Promise<unknown>;
  }
> = {
  "/editor/": {
    async change(page) {
      await moved(page).fill("1.5");
      await moved(page).press("Enter");
    },
    undo: (page) => button(page, "Undo").click(),
    expect: (page, used) => expect(moved(page)).toHaveValue(used ? "1.5" : "0"),
  },
  "/materials-textures/": {
    async change(page) {
      await metallic(page).fill("0.9");
      await metallic(page).press("Enter");
    },
    undo: (page) => button(page, "Reset material").click(),
    expect: (page, used) =>
      used
        ? expect(metallic(page)).toHaveValue("0.9")
        : expect(metallic(page)).not.toHaveValue("0.9"),
  },
  "/normal-mapping/": {
    change: (page) => normalMap(page).click(),
    undo: (page) => normalMap(page).click(),
    expect: (page, used) => expect(normalMap(page)).toBeChecked({ checked: !used }),
  },
  "/model-pipeline/": {
    change: (page) => button(page, "Accessors").click(),
    async expect(page, used) {
      await expect(main(page).getByRole("status")).toHaveText("Loaded with GLTFLoader");
      await expect(button(page, "Accessors")).toHaveAttribute("aria-pressed", String(used));
    },
  },
  "/lod/": {
    change: (page) => button(page, /^L2 to L3 at/).click(),
    expect: (page, used) =>
      expect(main(page).getByLabel(/^Displaced sphere at distance/)).toHaveAttribute(
        "aria-label",
        used ? /showing LOD 3/ : /at distance 6, showing LOD [01]/,
      ),
  },
  "/skeletal-animation/": {
    change: (page) => character(page).getByRole("button", { name: "Pause motion" }).click(),
    undo: (page) => character(page).getByRole("button", { name: "Play motion" }).click(),
    expect: (page, used) =>
      expect(
        character(page).getByRole("button", { name: used ? "Play motion" : "Pause motion" }),
      ).toBeVisible(),
  },
  "/animation-timing/": {
    change: (page) => button(page, "Next presented frame").click(),
    expect: (page, used) =>
      expect(main(page).getByText(used ? /^26 of 72$/ : /^25 of 72$/)).toBeVisible(),
  },
  "/renderer-performance/": {
    change: (page) => button(page, "Run renderer canary").click(),
    expect: (page, used) =>
      expect(page.getByTestId("renderer-canary-status")).toHaveText(
        used ? "Status: done" : "Status: ready",
        { timeout: 30_000 },
      ),
  },
  "/topology-performance/": {
    change: (page) => button(page, "Run topology renderer canary").click(),
    expect: (page, used) =>
      expect(page.getByTestId("topology-renderer-canary-status")).toHaveText(
        used ? "Status: done" : "Status: ready",
        { timeout: 30_000 },
      ),
  },
  "/benchmarks/": {
    change: (page) => button(page, "Run in this browser").click(),
    async expect(page, used, state) {
      const [pressed, ...cells] = addresses[addressOf(state)].benchmark!;
      await expect(main(page).locator('[aria-pressed="true"]')).toHaveText(pressed);
      if (used) {
        const status = main(page).getByRole("status");
        await expect(status).toHaveText("Every count matches.", { timeout: 30_000 });
      }
      const last = main(page).getByRole("row").last().getByRole("cell");
      for (const [index, text] of cells.entries())
        await expect(last.nth(index)).toHaveText(
          used ? new RegExp(`^${text}([\\d,.]+ ms)?$`) : text,
        );
    },
  },
};
const moved = (page: Page) =>
  page.getByRole("group", { name: "Translation" }).getByLabel("X", { exact: true });
const metallic = (page: Page) => page.getByRole("spinbutton", { name: "Metallic" });
const normalMap = (page: Page) => page.getByRole("checkbox", { name: "Apply normal map" });
const character = (page: Page) => page.getByRole("region", { name: "Animated character" });

async function act(page: Page, event: Event, state: State) {
  switch (event.type) {
    case "OPEN": {
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) await menu.click();
      return page.getByRole("link", { name: event.link, exact: true }).first().click();
    }
    case "FOLLOW":
      return main(page).getByRole("link", { name: event.link, exact: true }).click();
    case "ENTER":
      return page.goto(`.${event.to}`);
    case "LESSON": {
      const list = page.getByLabel("Lesson", { exact: true });
      if (await list.isVisible()) return list.selectOption(event.title);
      return page
        .getByRole("navigation", { name: "3D lessons" })
        .getByRole("button", { name: event.title, exact: true })
        .click();
    }
    case "WORKLOAD":
      return button(page, event.button).click();
    case "TRY":
      return experiments[pageOf(state)].change(page);
    case "UNDO":
      return experiments[pageOf(state)].undo!(page);
    case "BACK":
      return page.goBack();
    case "FORWARD":
      return page.goForward();
    case "RELOAD":
      return page.reload();
  }
}

/** Before React runs, a page shows its text but does not answer to clicks or to Back. */
async function awake(page: Page) {
  await page.waitForFunction(() => {
    const main = document.querySelector("main");
    return main && Object.keys(main).some((key) => key.startsWith("__reactFiber"));
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

async function expectState(page: Page, state: State) {
  const address = addressOf(state);
  const { heading, lesson } = addresses[address];
  await expect(page).toHaveURL(({ pathname, search }) => pathname + search === base + address, {
    timeout: 20_000,
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  await awake(page);
  if (lesson) {
    await expect(main(page).getByRole("heading", { level: 2 }).first()).toHaveText(lesson);
    await expect(
      page.getByLabel(`Interactive 3D view for ${lesson}`, { exact: true }),
    ).toBeVisible();
  }
  await experiments[pageOf(state)]?.expect(page, state.context.used, state);
}

test.describe.configure({ mode: "parallel", timeout: 180_000 });

for (const [index, journey] of journeys.entries()) {
  test(`journey ${index + 1} of ${journeys.length}`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("./");
    let state: State = start;
    await expectState(page, state);
    for (const event of journey) {
      const before = state;
      state = transition(machine, state, event)[0];
      await test.step(name(event), async () => {
        await act(page, event, before);
        await expectState(page, state);
      });
    }
    expect(problems).toEqual([]);
  });
}

test("a broken link shows the default instead of failing", async ({ page }) => {
  await page.goto("benchmarks/?workload=nope");
  await expect(main(page).locator('[aria-pressed="true"]')).toHaveText("Editing a mesh");
  await page.goto("./?lesson=nope");
  await expect(page.getByLabel("Interactive 3D view for Coordinate systems")).toBeVisible();
});
