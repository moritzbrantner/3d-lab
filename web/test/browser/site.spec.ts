import { type Page, expect, test } from "@playwright/test";

const problems = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") found.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(problems.get(page)).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

/** Opens a page and waits until its scene runs, so input does not arrive before React does. */
async function openScene(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("canvas[data-engine]").first()).toBeAttached();
}

test("a lesson can be chosen and changes the notes", async ({ page, isMobile }) => {
  await openScene(page, "./");
  if (isMobile) await page.getByLabel("Lesson", { exact: true }).selectOption("Vertices");
  else
    await page
      .getByRole("navigation", { name: "3D lessons" })
      .getByRole("button", { name: "Vertices" })
      .click();
  await expect(page.getByLabel("Interactive 3D view for Vertices")).toBeVisible();
});

const early = [
  ["./", "Vertices", "?lesson=vertices"],
  ["benchmarks/", "Sending it to the GPU", "?workload=uploads"],
] as const;
for (const [address, name, query] of early) {
  test(`a choice made before the scripts arrive is kept: ${name}`, async ({ page, isMobile }) => {
    // As on a slow connection, the page is only its HTML until its scripts are let through.
    let deliver = () => {};
    const late = new Promise<void>((resolve) => (deliver = resolve));
    await page.route(/\.js$/, async (route) => {
      await late;
      await route.continue();
    });
    await page.goto(address, { waitUntil: "commit" });
    const main = page.getByRole("main");
    // A phone shows the lessons as a list, a wide screen as buttons.
    const list = address === "./" && isMobile;
    const control = list
      ? main.getByRole("combobox", { name: "Lesson", exact: true })
      : main.getByRole("button", { name, exact: true });
    // The visitor chooses at once. The control may make them wait for the scripts, but not forget.
    const chosen = list ? control.selectOption(name) : control.click();
    await Promise.race([chosen, expect(control).toBeDisabled()]);
    deliver();
    await chosen;
    await expect(page).toHaveURL((url) => url.search === query);
    await (list
      ? expect(control).toHaveValue(query.split("=")[1]!)
      : expect(control).toHaveAttribute("aria-pressed", "true"));
  });
}

test("without WebGL a page says so and keeps its text and controls", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("./?lesson=transforms");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cannot draw the 3D view");
  await expect(page.getByRole("heading", { level: 2, name: "Transforms" })).toBeVisible();
  const scale = page.getByRole("spinbutton", { name: /^Scale/ });
  await scale.fill("1.5");
  await scale.press("Enter");
  await expect(scale).toHaveValue("1.5");
  // three.js logs the missing context. Nothing else may go wrong.
  const found = problems.get(page)!;
  expect(found.filter((problem) => !/WebGL context/.test(problem))).toEqual([]);
  found.length = 0;
});

test("a finger can scroll the page from a lesson but not from the editor", async ({ page }) => {
  await openScene(page, "./");
  await expect(page.locator("canvas[data-engine]").first()).toHaveCSS("touch-action", "pan-y");
  await openScene(page, "editor/");
  await expect(page.locator("canvas[data-engine]").first()).toHaveCSS("touch-action", "none");
});

test("an exact translation in the editor can be undone", async ({ page }) => {
  await openScene(page, "editor/");
  const x = page.getByRole("group", { name: "Translation" }).getByLabel("X", { exact: true });
  await x.fill("1.5");
  await x.press("Enter");
  const undo = page.getByRole("button", { name: "Undo" }).first();
  await undo.click();
  await expect(x).toHaveValue("0");
});

test("materials change by exact value and reset", async ({ page }) => {
  await openScene(page, "materials-textures/");
  const metallic = page.getByRole("spinbutton", { name: "Metallic" });
  const before = await metallic.inputValue();
  await metallic.fill("0.9");
  await metallic.press("Enter");
  await expect(metallic).toHaveValue("0.9");
  await page.getByRole("button", { name: "Reset material" }).click();
  await expect(metallic).toHaveValue(before);
});

test("the normal map can be switched off", async ({ page }) => {
  await openScene(page, "normal-mapping/");
  const apply = page.getByRole("checkbox", { name: "Apply normal map" });
  await apply.click();
  await expect(apply).not.toBeChecked();
});

test("the glTF file loads and each stage can be opened", async ({ page }) => {
  await openScene(page, "model-pipeline/");
  await expect(page.getByRole("status")).toHaveText("Loaded with GLTFLoader");
  await page.getByRole("button", { name: "Accessors" }).click();
  await expect(page.getByRole("button", { name: "Accessors" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the level of detail follows the camera distance", async ({ page }) => {
  await openScene(page, "lod/");
  const view = page.getByLabel(/^Displaced sphere at distance/);
  await expect(view).toHaveAttribute("aria-label", /at distance 6, showing LOD [01]/);
  await page.getByRole("button", { name: /^L2 to L3 at/ }).click();
  await expect(view).toHaveAttribute("aria-label", /showing LOD 3/);
});

test("the character pauses and steps by one frame", async ({ page }) => {
  await openScene(page, "skeletal-animation/");
  const character = page.getByRole("region", { name: "Animated character" });
  await character.getByRole("button", { name: "Pause motion" }).click();
  const time = character.getByRole("spinbutton", { name: /^Exact time/ });
  const before = Number(await time.inputValue());
  await character.getByRole("button", { name: /^Next frame/ }).click();
  await expect.poll(async () => Number(await time.inputValue())).not.toBe(before);
});

test("steady and uneven frames can be compared", async ({ page }) => {
  await openScene(page, "animation-timing/");
  await page.getByRole("button", { name: "Next presented frame" }).click();
  await expect(page.getByText(/^26 of 72$/)).toBeVisible();
});

test("the renderer page links to both benchmarks", async ({ page }) => {
  await page.goto("renderer-comparison/");
  await page.getByRole("link", { name: "object and resource reuse" }).click();
  await expect(page.getByTestId("renderer-canary-status")).toBeVisible();
  await page.goto("renderer-comparison/");
  await page.getByRole("link", { name: "topology edits" }).click();
  await page.getByRole("button", { name: "Run topology renderer canary" }).click();
  await expect(page.getByTestId("topology-renderer-canary-status")).toHaveText("Status: done");
});

test("the lessons can be walked through in order", async ({ page }) => {
  await openScene(page, "./");
  const previous = page.getByRole("button", { name: "Previous lesson" });
  const next = page.getByRole("button", { name: "Next lesson" });
  await expect(page.getByText("Lesson 1 of 20")).toBeVisible();
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(page.getByLabel("Interactive 3D view for Vertices")).toBeVisible();
  await expect(page.getByText("Lesson 2 of 20")).toBeVisible();
  await previous.click();
  await expect(page.getByLabel("Interactive 3D view for Coordinate systems")).toBeVisible();
  await page.goto("./?lesson=gltf-animation");
  await expect(page.getByText("Lesson 20 of 20")).toBeVisible();
  await expect(next).toBeDisabled();
});

test("the page links to the other labs", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Labs" }).click();
  await expect(
    page.getByRole("dialog", { name: "Labs" }).getByRole("link", { name: /Collision Lab/ }),
  ).toHaveAttribute("href", "https://moritzbrantner.github.io/collision-lab/");
});

test("a benchmark chart reads out the numbers of the table", async ({ page }) => {
  await page.goto("benchmarks/");
  const chart = page.getByRole("region", { name: "Chart" });
  const legend = chart.locator("figcaption");

  await expect(chart.locator("polyline")).toHaveCount(2);
  for (const line of await chart.locator("polyline").all()) {
    await expect(line).not.toHaveCSS("stroke", "none");
  }
  await chart.getByRole("slider").press("Home");
  await expect(legend).toContainText("Triangles in the mesh 288");
  await chart.getByRole("slider").press("End");
  await expect(legend).toContainText("Triangles in the mesh 18,432");
  const counts = await page.getByRole("row").last().locator("td").allInnerTexts();
  expect(counts).toHaveLength(4);
  for (const count of counts.slice(2)) await expect(legend).toContainText(count);
});
