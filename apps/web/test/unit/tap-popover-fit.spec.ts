import { describe, expect, it } from 'vitest';
import {
  endOnColumnEdge,
  endOnRowDivider,
  fitAcrossRows,
  fitTapPopover,
} from '../../app/utils/tap-popover-fit';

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

// Body rows of a timesheet 45px apart, the tapped one first; the last is the Total row.
const rows = [
  { top: 383, bottom: 427 },
  { top: 427, bottom: 472 },
  { top: 472, bottom: 517 },
  { top: 517, bottom: 562 },
];

describe('endOnRowDivider', () => {
  it('moves a bottom edge that cuts a row on to the divider below it', () => {
    expect(endOnRowDivider({ top: 427, bottom: 503 }, 'bottom', rows)).toEqual({
      top: 427,
      bottom: 517,
    });
  });

  it('grows by one row at most, however many rows the popover spans', () => {
    expect(endOnRowDivider({ top: 427, bottom: 520 }, 'bottom', rows).bottom).toBe(562);
  });

  it('keeps an edge that lies on a divider or past the last row', () => {
    const onDivider = { top: 427, bottom: 517 };
    const pastLast = { top: 520, bottom: 600 };
    expect(endOnRowDivider(onDivider, 'bottom', rows)).toEqual(onDivider);
    expect(endOnRowDivider(pastLast, 'bottom', rows)).toEqual(pastLast);
  });

  it('moves the top edge of a popover opened above on to the divider above it', () => {
    expect(endOnRowDivider({ top: 490, bottom: 570 }, 'top', rows)).toEqual({
      top: 472,
      bottom: 570,
    });
  });
});

describe('endOnColumnEdge', () => {
  // The tablet timesheet's Acme columns: Exported, Direct, Total, then Globex Exported.
  const cells = [
    { left: 280, right: 365 },
    { left: 365, right: 450 },
    { left: 450, right: 536 },
    { left: 536, right: 622 },
  ];

  it("moves a right edge that cuts a cell on to that cell's edge", () => {
    expect(endOnColumnEdge(511, cells, 794)).toBe(536);
  });

  it('keeps an edge that lies between cells', () => {
    expect(endOnColumnEdge(450, cells, 794)).toBe(450);
  });

  it('keeps the edge when the cell runs past the limit', () => {
    expect(endOnColumnEdge(511, cells, 520)).toBe(511);
  });
});

describe('fitAcrossRows', () => {
  // A phone's Daily rhythm: seven rows on a 15px pitch, their cells 9.25px tall (gaps of 5.75px),
  // under the hour labels' half gap (-1.5) and over the legend's clearance (114).
  const rows = Array.from({ length: 7 }, (_, index) => ({
    top: index * 15,
    bottom: index * 15 + 9.25,
  }));
  const limits = { top: -1.5, bottom: 114 };

  it('starts in the gap next to the tapped row and grows to the middle of the next gap', () => {
    expect(fitAcrossRows(rows, 0, 52, limits)).toEqual({
      side: 'bottom',
      sideOffset: 2.875,
      height: 72.125 - 12.125,
    });
  });

  it('ends where it falls in the outer gap before the legend', () => {
    expect(fitAcrossRows(rows, 3, 52, limits)).toEqual({
      side: 'bottom',
      sideOffset: 2.875,
      height: 52,
    });
  });

  it('grows past the last row only half a row gap', () => {
    expect(fitAcrossRows(rows, 2, 52, limits)?.height).toBe(102.125 - 42.125);
  });

  it('opens above when below would reach the legend', () => {
    expect(fitAcrossRows(rows, 6, 52, limits)).toEqual({
      side: 'top',
      sideOffset: 2.875,
      height: 87.125 - 27.125,
    });
  });

  it('stops above at the hour labels when the next gap reaches past them', () => {
    expect(fitAcrossRows(rows, 4, 52, limits)).toEqual({
      side: 'top',
      sideOffset: 2.875,
      height: 57.125 + 1.5,
    });
  });

  it('fits neither side when it is taller than the room on both', () => {
    expect(fitAcrossRows(rows, 3, 64, limits)).toBeNull();
  });
});
