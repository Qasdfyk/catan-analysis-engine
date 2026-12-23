// Plays a whole game against each level on the play page by clicking it, then
// opens the review of that game. Run after `npm run build`, from web/:
//
//   node scripts/play-e2e.mjs [normal|hard]    one level only
//
// Serves web/dist itself; BASE_URL tests another address instead (the live
// page, a dev server). The normal game is played on a phone's screen, the hard
// one on a desktop's. The phone keeps the default, where the page declines the
// bots' offers; the desktop turns that off and answers them. Uses the Playwright of catan-project's e2e folder next
// to this repo. Fails on any console error: a refused move of a bot is one.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const { chromium } = createRequire(new URL('../../../catan-project/e2e/', import.meta.url))('playwright');
const SHOTS = process.env.SCREENSHOTS;
const levels = process.argv.length > 2 ? process.argv.slice(2) : ['normal', 'hard'];
const deadline = Date.now() + 10 * 60_000;

let server = null;
let BASE_URL = process.env.BASE_URL;
if (!BASE_URL) {
  server = await preview({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'warn', preview: { port: 5198 } });
  BASE_URL = server.resolvedUrls.local[0].replace(/\/$/, '');
}

const browser = await chromium.launch();
try {
  await Promise.all(levels.map(playGame));
} finally {
  await browser.close();
  await server?.close();
}

async function playGame(level) {
  const page = await (await browser.newContext({ viewport: level === 'normal' ? { width: 390, height: 844 } : { width: 1440, height: 900 } })).newPage();
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  const shot = async (name) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${level}-${name}.png`, fullPage: true });
  };
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const button = (name) => page.getByRole('button', { name });

  // The person of this test plays quickly and not well: it builds what it can
  // on a random spot, buys cards, takes every trade it can pay for.
  async function target(kind) {
    const targets = await page.locator(`[data-target^="${kind}"]`).all();
    if (targets.length === 0) return false;
    const spot = pick(targets);
    await spot.scrollIntoViewIfNeeded({ timeout: 1000 });
    const box = await spot.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    return true;
  }
  async function click(locator) {
    if ((await locator.count()) === 0 || !(await locator.first().isEnabled())) return false;
    await locator.first().click();
    return true;
  }
  async function step() {
    const text = (await page.getByTestId('instruction').textContent()) ?? '';
    if (text === 'Place a settlement.') return target('settlement');
    if (/^Place a (free )?road/.test(text)) return target('road');
    if (text === 'Roll the dice.') return click(button('Roll dice'));
    if (text.startsWith('Move the robber')) return target('robber');
    if (text.startsWith('Choose a player')) return click(page.getByRole('region', { name: 'Steal' }).getByRole('button'));
    if (text.startsWith('Discard')) {
      const panel = page.getByRole('region', { name: 'Discard cards' });
      if (await click(panel.getByRole('button', { name: /^Discard \(/ }))) return true;
      for (const more of await panel.getByRole('button', { name: /more$/ }).all()) if (await more.isEnabled()) return click(more);
    }
    const offer = page.getByRole('region', { name: 'Trade offer' });
    if ((await offer.count()) > 0) offers += 1;
    if ((await offer.getByRole('button', { name: 'Accept' }).count()) > 0 && (await offer.getByRole('button', { pressed: true }).count()) === 0) {
      return (await click(offer.getByRole('button', { name: 'Accept' }))) || click(offer.getByRole('button', { name: 'Decline' }));
    }
    if (!text.startsWith('Build, trade')) return false;
    const build = page.getByRole('region', { name: 'Build' });
    for (const [name, kind] of [['City', 'city'], ['Settlement', 'settlement'], ['Road', 'road']]) {
      if (await click(build.getByRole('button', { name }))) return target(kind);
    }
    if (await click(button('Buy a card'))) return true;
    return click(button('End turn'));
  }

  await page.goto(`${BASE_URL}/play.html?fast`);
  await page.getByRole('radio', { name: level === 'hard' ? /^Hard/ : /^Normal/ }).check();
  await button('Start the game').click();
  await page.getByTestId('instruction').waitFor();
  const answers = level === 'hard';
  const declining = page.getByRole('switch', { name: /Decline trade offers/ });
  assert.equal(await declining.isChecked(), true, 'offers are not declined by default');
  if (answers) await declining.uncheck();
  let offers = 0;
  const over = page.getByRole('dialog', { name: 'Game over' });
  let steps = 0;
  let reloaded = false;
  while ((await over.count()) === 0) {
    assert.ok(Date.now() < deadline, `no winner in time; the page says: ${await page.getByTestId('instruction').textContent()}`);
    assert.deepEqual(problems, []);
    const acted = await step().catch((e) => {
      // The bots move while the test looks: what it was about to click may be gone
      if (/detached|not attached|Timeout|not visible/.test(String(e))) return false;
      throw e;
    });
    await page.waitForTimeout(acted ? 15 : 40);
    if (steps === 250) await shot('play-middle');
    if (++steps === 300 && !reloaded) {
      reloaded = true;
      const turn = await page.locator('.points').allTextContents();
      await page.reload();
      await page.getByTestId('instruction').waitFor();
      assert.equal((await page.locator('.points').allTextContents()).length, turn.length);
    }
  }
  await shot('play-over');
  assert.equal(offers > 0, answers, answers ? 'no bot offered a trade' : 'an offer was shown though they are declined');
  const declined = JSON.parse(await page.evaluate(() => localStorage.getItem('catan-play:finished-declined')));
  assert.equal(declined.length > 0, !answers, `${declined.length} answers given for the person`);
  const record = JSON.parse(await page.evaluate(() => localStorage.getItem('catan-play:finished')));
  if (SHOTS) writeFileSync(`${SHOTS}/${level}-record.json`, JSON.stringify(record));
  console.log(`${level}: ${record.events.length} events, points ${record.result.victory_points}, seat ${record.result.winner_seat} won`);

  await over.getByRole('button', { name: 'Review this game' }).click();
  await page.getByText('Your game').first().waitFor();
  // Every decision graded: the caption under the score turns from the count into its name
  await page.locator('.summary-score').getByText('good decisions', { exact: true }).waitFor({ timeout: 240_000 });
  assert.match((await page.locator('.summary-good').textContent()) ?? '', /^\d+\/\d+$/);
  await page.locator('.summary-costly button').first().click();
  await page.locator('.move-card').getByText('to win').first().waitFor();
  const { width } = page.viewportSize();
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, 'the review is wider than the screen');
  await shot('play-review');

  // From one game to the next: the example comes graded and opens on its
  // costliest decision, another one waits for its grades at the start.
  const games = page.getByLabel('Example games');
  await games.selectOption({ index: 1 });
  await page.locator('.summary').getByText('Ada won with 11 points').waitFor();
  await page.locator('.costly.on').waitFor();
  await games.selectOption({ index: 2 });
  await page.locator('.move-card').getByText('Start of the game').waitFor();
  assert.deepEqual(problems, []);
  console.log(`${level}: played, reloaded and reviewed without an error.`);
}
