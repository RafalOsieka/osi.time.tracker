// The screen list every capture writes next to its shots, `<outDir>/screens.json`: each screen's
// id, title, what it shows and its themes, one `<outDir>/<theme>-<id>.png` per theme. A design
// review reads it to pick and describe the screens (`AGENTS.md`, Design reviews).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The colour schemes a screen is captured in. Dark only where it shows something light doesn't:
 * the pages, and one screen of each kind (a dialog, a menu, a popover), so a review stays within
 * the images a model keeps in view.
 */
export const THEMES = { both: ['light', 'dark'], light: ['light'] } as const;
export type Themes = keyof typeof THEMES;
export type Theme = (typeof THEMES)[Themes][number];

type ListedScreen = { id: string; title: string; shows: string; themes: Themes };

export function writeScreenList(out: string, screens: ReadonlyArray<ListedScreen>): void {
  const list = screens.map(({ id, title, shows, themes }) => ({
    id,
    title,
    shows,
    themes: THEMES[themes],
  }));
  writeFileSync(join(out, 'screens.json'), `${JSON.stringify(list, null, 2)}\n`);
}
