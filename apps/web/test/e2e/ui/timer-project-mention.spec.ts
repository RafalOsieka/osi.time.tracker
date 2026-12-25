import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import { url } from '../helpers/url';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUser } from '../helpers/seed';
import { loginAs as fillLogin, reloadHydrated } from '../helpers/ui';
import { setupServer } from '../harness/setup-server';
import { apiLogin } from '../helpers/auth';
import { createProject, jsonBody } from '../helpers/http';
import type { TimeEntryDto } from '../../../shared/types/time-entry';

const describeProjectMention = requireBrowser();

describeProjectMention('top-bar @project mention journey', async () => {
  const dbUrl = await provisionDatabase();
  const user = await seedUser(dbUrl, { displayName: 'Mention' });
  await setupServer({ databaseUrl: dbUrl, browser: true });

  it('picks a project with @, starts in it, and re-projects the running entry', async () => {
    const { jar, token } = await apiLogin(user.email, user.password);
    await createProject(jar, token, 'Helios');
    await createProject(jar, token, 'Nordwind');

    const page = await createPage('/timer');
    await fillLogin(page, user.email, user.password, { height: 900 });

    const titleInput = page
      .locator('[data-testid="timer-title-input"] input, [data-testid="timer-title-input"]')
      .first();
    const pickProject = async (name: string) => {
      const option = page.locator('[role="option"]').filter({ hasText: name }).first();
      await option.waitFor({ state: 'visible', timeout: 10_000 });
      // Combobox options can re-render mid-click; use a DOM click for stability.
      await option.evaluate((el: HTMLElement) => el.click());
    };
    const runningEntry = async () =>
      jsonBody<TimeEntryDto>(
        await fetch(url('/api/time-entries/running'), { headers: { cookie: jar.header() } }),
      );

    await titleInput.click();
    await titleInput.fill('fix login @hel');
    await pickProject('Helios');

    const chip = page.locator('[data-testid="timer-project-chip"]');
    await chip.waitFor({ state: 'visible' });
    expect(await chip.innerText()).toContain('Helios');
    expect(await titleInput.inputValue()).toBe('fix login');

    await page.click('[data-testid="timer-toggle-button"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="timer-toggle-button"]')
          ?.getAttribute('aria-pressed') === 'true',
    );
    const started = await runningEntry();
    expect(started.taskName).toBe('fix login');
    expect(started.projectName).toBe('Helios');

    // Re-project while running: mention another project after the title. The field hugs its
    // text, so click at its end to put the caret after the title.
    const titleBox = await titleInput.boundingBox();
    if (!titleBox) {
      throw new Error('The title field has no box.');
    }
    await titleInput.click({ position: { x: titleBox.width - 1, y: titleBox.height / 2 } });
    await titleInput.press('End');
    await titleInput.pressSequentially(' @nord');
    await pickProject('Nordwind');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="timer-project-chip"]')?.textContent?.includes('Nord'),
    );
    // The PATCH is sent right after the pick; wait for it to land.
    await expect.poll(async () => (await runningEntry()).projectName).toBe('Nordwind');
    const reprojected = await runningEntry();
    expect(reprojected.id).toBe(started.id);
    expect(reprojected.taskName).toBe('fix login');

    // After a reload the running title stays readable next to the chip.
    await reloadHydrated(page);
    await page.locator('[data-testid="timer-project-chip"]').waitFor({ state: 'visible' });
    expect(await titleInput.inputValue()).toBe('fix login');
    const [inputBox, chipBox] = await Promise.all([
      titleInput.boundingBox(),
      page.locator('[data-testid="timer-project-chip"]').boundingBox(),
    ]);
    // In the top-bar timer the chip follows the title (the running card), so it never covers it.
    expect(chipBox!.x).toBeGreaterThanOrEqual(inputBox!.x + inputBox!.width - 1);

    // Cleanup: stop the entry so it doesn't leak into other test files.
    await fetch(url(`/api/time-entries/${reprojected.id}`), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({ stoppedAt: new Date().toISOString() }),
    });
    await page.close();
  });

  it('removes the chip by touch, without a hover', async () => {
    const { jar, token } = await apiLogin(user.email, user.password);
    await createProject(jar, token, 'Touchstone');

    const page = await createPage('/timer', { hasTouch: true, isMobile: true });
    await fillLogin(page, user.email, user.password, { width: 1024, height: 900 });
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);

    const titleInput = page
      .locator('[data-testid="timer-title-input"] input, [data-testid="timer-title-input"]')
      .first();
    await titleInput.tap();
    await titleInput.fill('touch @touchst');
    const option = page.locator('[role="option"]').filter({ hasText: 'Touchstone' }).first();
    await option.waitFor({ state: 'visible', timeout: 10_000 });
    await option.evaluate((el: HTMLElement) => el.click());

    const chip = page.locator('[data-testid="timer-project-chip"]');
    await chip.waitFor({ state: 'visible' });
    const remove = page.locator('[data-testid="timer-project-chip-remove"]');
    // Shown at rest: a touch screen has no hover to reveal it.
    await expect.poll(async () => (await remove.boundingBox())?.width ?? 0).toBeGreaterThan(8);
    await remove.tap();
    await chip.waitFor({ state: 'detached' });
    expect(await titleInput.inputValue()).toBe('touch');
    await page.close();
  });
});
