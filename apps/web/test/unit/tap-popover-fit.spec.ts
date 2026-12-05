import { describe, expect, it } from 'vitest';
import { fitTapPopover } from '../../app/utils/tap-popover-fit';

// A 76px popover opening 8px under a mark that spans 480–504, or 8px above it.
const below = { top: 512, bottom: 588 };
const above = { top: 396, bottom: 472 };

describe('fitTapPopover', () => {
  it('opens below when every control there is cleared by 8px or covered whole', () => {
    const cleared = { top: 596, bottom: 640 };
    const covered = { top: 520, bottom: 564 };
    expect(fitTapPopover(below, above, [cleared, covered])).toEqual({ side: 'bottom' });
  });

  it('opens above when below would cut a control and above leaves every one whole', () => {
    const pill = { top: 580, bottom: 624 };
    expect(fitTapPopover(below, above, [pill])).toEqual({ side: 'top' });
  });

  it('counts a control less than 8px away as cut', () => {
    const pill = { top: 592, bottom: 636 };
    expect(fitTapPopover(below, null, [pill]).side).toBe('bottom');
    expect(fitTapPopover(below, null, [pill]).minHeight).toBe(636 - 512);
  });

  it('grows below to cover a cut control whole when above cuts one too', () => {
    const fieldAbove = { top: 356, bottom: 400 };
    const pill = { top: 580, bottom: 624 };
    expect(fitTapPopover(below, above, [fieldAbove, pill])).toEqual({
      side: 'bottom',
      minHeight: 624 - 512,
    });
  });

  it('keeps growing while the grown edge cuts the next control', () => {
    const pill = { top: 580, bottom: 624 };
    const nextField = { top: 628, bottom: 672 };
    expect(fitTapPopover(below, null, [pill, nextField]).minHeight).toBe(672 - 512);
  });
});
