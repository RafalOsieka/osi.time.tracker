import { h } from 'vue';
import { describe, expect, it } from 'vitest';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import ColumnList from '../../app/components/ColumnList.vue';
import ColumnRow from '../../app/components/ColumnRow.vue';
import ColumnCell from '../../app/components/ColumnCell.vue';

const columns = [
  { key: 'state', track: '1.5rem', header: 'State', headerSrOnly: true },
  { key: 'title', track: { fr: 3, min: '8rem' }, header: 'Task' },
  { key: 'actions', track: '1.5rem', header: 'Actions' },
] as const;

describe('ColumnList', () => {
  it('shares tracks across header and cells with accessible roles', async () => {
    const wrapper = await mountSuspended(ColumnList, {
      props: { columns, narrow: '1.5rem minmax(0,1fr) 1.5rem' },
      slots: {
        default: () =>
          h(ColumnRow, null, () => [
            h(
              ColumnCell,
              { columns, col: 'state', narrow: { col: [1, 2], row: 1 } },
              () => 'Ready',
            ),
            h(
              ColumnCell,
              { columns, col: 'title', to: 'actions', narrow: { col: [2, 4], row: 2 } },
              () => 'Task',
            ),
            h(ColumnCell, {
              columns,
              col: 'actions',
              narrow: { col: [3, 4], row: 1 },
              'data-testid': 'empty-action',
            }),
          ]),
      },
    });

    const table = wrapper.find('[role="table"]');
    expect(table.attributes('style')).toContain('1.5rem minmax(8rem,3fr) 1.5rem');
    expect(wrapper.classes()).toContain('@container/list');
    const headers = wrapper.findAll('[role="columnheader"]');
    expect(headers).toHaveLength(3);
    expect(headers.map((header) => header.attributes('style'))).toEqual([
      'grid-column: 1;',
      'grid-column: 2;',
      'grid-column: 3;',
    ]);
    expect(headers[0]?.classes()).not.toContain('sr-only');
    expect(headers[0]?.find('span').classes()).toContain('sr-only');
    expect(wrapper.findAll('[role="row"]')).toHaveLength(2);
    expect(wrapper.findAll('[role="cell"]')).toHaveLength(3);
    expect(wrapper.find('[role="cell"]').element.parentElement?.className).toContain(
      'grid-cols-subgrid',
    );
    expect(wrapper.find('[data-testid="empty-action"]').exists()).toBe(true);
    const titleCell = wrapper.findAll('[role="cell"]')[1];
    expect(titleCell?.attributes('style')).toContain('--col: 2 / 4');
    expect(titleCell?.attributes('style')).toContain('--narrow-col: 2 / 4');
    expect(titleCell?.attributes('style')).toContain('--narrow-row: 2');
    expect(table.attributes('style')).toContain('--narrow-cols: 1.5rem minmax(0,1fr) 1.5rem');
    expect(table.classes()).toContain('@max-[40rem]/list:block');
    expect(wrapper.find('[role="row"]').classes()).toContain('sticky');
    // Opaque, in the list card's colour, so rows scrolled under the sticky header never show.
    expect(wrapper.find('[role="row"]').classes()).toContain('bg-default');
  });

  it('moves to its medium tracks, cells and captions below 52rem when it has them', async () => {
    const twoLine = [
      { key: 'state', track: '1.5rem', medium: { track: '2rem' } },
      { key: 'title', track: { fr: 3, min: '8rem' }, header: 'Task' },
      {
        key: 'actions',
        track: '1.5rem',
        header: 'Actions',
        medium: { header: { col: [2, 3], row: 2 } },
      },
    ] as const;
    const wrapper = await mountSuspended(ColumnList, {
      props: { columns: twoLine, narrow: '1fr' },
      slots: {
        default: () =>
          h(ColumnRow, null, () => [
            h(
              ColumnCell,
              {
                columns: twoLine,
                col: 'actions',
                narrow: { col: [1, 2], row: 1 },
                medium: { col: [2, 3], row: 2 },
                'data-testid': 'moved',
              },
              () => 'Edit',
            ),
            h(
              ColumnCell,
              { columns: twoLine, col: 'title', narrow: { col: [1, 2], row: 1 } },
              () => 'Task',
            ),
          ]),
      },
    });

    const table = wrapper.find('[role="table"]');
    expect(table.attributes('style')).toContain('--medium-cols: 2rem minmax(8rem,3fr) 1.5rem');
    expect(table.attributes('style')).toContain('--medium-text-start: 2.75rem');
    expect(table.classes()).toContain('@max-[52rem]/list:grid-cols-(--medium-cols)!');
    const moved = wrapper.find('[data-testid="moved"]');
    expect(moved.attributes('style')).toContain('--medium-col: 2 / 3');
    expect(moved.attributes('style')).toContain('--medium-row: 2');
    expect(moved.classes()).toContain('@max-[52rem]/list:row-(--medium-row)');
    // A cell without a medium place keeps its desktop column.
    expect(wrapper.findAll('[role="cell"]')[1]?.classes()).not.toContain(
      '@max-[52rem]/list:row-(--medium-row)',
    );
    const actionsHeader = wrapper.findAll('[role="columnheader"]')[2];
    expect(actionsHeader?.attributes('style')).toContain('--medium-col: 2 / 3');
    expect(actionsHeader?.attributes('style')).toContain('--medium-row: 2');
  });

  it('shows a caption band on the narrow tracks when columns place their captions there', async () => {
    const banded = [
      { key: 'expand', track: '1.5rem' },
      {
        key: 'title',
        track: { fr: 1, min: '8rem' },
        header: 'Comment',
        narrowHeader: { col: [2, 4], row: 1 },
      },
      {
        key: 'tracked',
        track: '4rem',
        header: 'Tracked',
        align: 'end',
        narrowHeader: { col: [3, 4], row: 2 },
      },
      { key: 'state', track: '1.5rem', header: 'State' },
    ] as const;
    const wrapper = await mountSuspended(ColumnList, { props: { columns: banded, narrow: '1fr' } });

    const band = wrapper.get('[role="row"]');
    expect(band.classes()).not.toContain('@max-[40rem]/list:sr-only');
    expect(band.classes()).toContain('@max-[40rem]/list:grid-cols-(--narrow-cols)');
    const [, comment, tracked, state] = wrapper.findAll('[role="columnheader"]');
    expect(comment?.attributes('style')).toContain('--narrow-col: 2 / 4');
    expect(tracked?.attributes('style')).toContain('--narrow-row: 2');
    expect(tracked?.classes()).toContain('@max-[40rem]/list:col-(--narrow-col)!');
    // A caption with no narrow place stays for screen readers there.
    expect(state?.classes()).toContain('@max-[40rem]/list:sr-only');
  });

  it('keeps its captions for screen readers only on the narrow tracks without a band', async () => {
    const wrapper = await mountSuspended(ColumnList, { props: { columns, narrow: '1fr' } });
    expect(wrapper.get('[role="row"]').classes()).toContain('@max-[40rem]/list:sr-only');
  });

  it('stays in its desktop layout down to the narrow one without medium columns', async () => {
    const wrapper = await mountSuspended(ColumnList, { props: { columns, narrow: '1fr' } });
    const table = wrapper.find('[role="table"]');
    expect(table.attributes('style')).not.toContain('--medium-cols');
    expect(table.classes()).not.toContain('@max-[52rem]/list:grid-cols-(--medium-cols)!');
  });

  it('can disable the sticky header', async () => {
    const wrapper = await mountSuspended(ColumnList, {
      props: { columns, narrow: '1fr', stickyHeader: false },
    });
    expect(wrapper.find('[role="row"]').classes()).not.toContain('sticky');
  });

  it('exposes an expandable row relationship', async () => {
    const wrapper = await mountSuspended(ColumnRow, {
      props: { expanded: true, detailsId: 'details' },
    });
    expect(wrapper.attributes('aria-expanded')).toBe('true');
    expect(wrapper.attributes('aria-controls')).toBe('details');
  });
});
