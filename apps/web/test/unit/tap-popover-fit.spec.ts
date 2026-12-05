import { describe, expect, it } from 'vitest';
import { fitTapPopover, growTapPopover } from '../../app/utils/tap-popover-fit';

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

// A 290 × 76px popover under a tapped value, over the next row (values 441–457) and reaching into
// the row after it (values 484–500, a flagged one's underline to 506).
const box = { top: 427, bottom: 503, left: 233, right: 523 };

describe('growTapPopover', () => {
  it('keeps its size when every value is covered whole or cleared by 8px', () => {
    const nextRow = { top: 441, bottom: 457, left: 340, right: 350 };
    const besideIt = { top: 441, bottom: 457, left: 531, right: 541 };
    const rowAfter = { top: 529, bottom: 545, left: 340, right: 350 };
    expect(growTapPopover(box, [nextRow, besideIt, rowAfter])).toEqual({ width: 290, height: 76 });
  });

  it('grows down to cover whole a value its bottom edge cuts', () => {
    const underlined = { top: 484, bottom: 506, left: 407, right: 433 };
    expect(growTapPopover(box, [underlined])).toEqual({ width: 290, height: 506 - 427 });
  });

  it('grows across to cover whole a value its end edge cuts', () => {
    const total = { top: 441, bottom: 457, left: 510, right: 530 };
    expect(growTapPopover(box, [total])).toEqual({ width: 530 - 233, height: 76 });
  });

  it('grows down and across to cover whole a value cut at its corner', () => {
    const corner = { top: 484, bottom: 506, left: 510, right: 530 };
    expect(growTapPopover(box, [corner])).toEqual({ width: 530 - 233, height: 506 - 427 });
  });

  it('grows down by its corner radius past a covered value under a rounded bottom corner', () => {
    const underCorner = { top: 484, bottom: 500, left: 500, right: 520 };
    const midRow = { top: 484, bottom: 500, left: 340, right: 350 };
    expect(growTapPopover(box, [midRow], 12)).toEqual({ width: 290, height: 76 });
    expect(growTapPopover(box, [underCorner, midRow], 12)).toEqual({
      width: 290,
      height: 76 + 12,
    });
  });
});
