import { fileURLToPath } from 'node:url';
import betterTailwind from 'eslint-plugin-better-tailwindcss';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';

/*
 * Colours come from the theme's tokens (docs/agents/ui-guidelines.md, Styles): no palette shade,
 * black or white, hex value or colour function in a class, wherever a class string is written
 * (`class`, `:ui`, a string in a variable, the `class` of an `h()` call). A disable comment for the
 * rule, in the script or the template, fails too. The colours that predate the rule are counted per
 * file in `eslint-suppressions.json` (`eslint --suppress-rule`), one at the root and one in
 * `apps/extension`, which CI also lints on its own, so only new ones fail. After fixing one, run
 * `pnpm exec eslint . --prune-suppressions` in the same directory to lower the count.
 */

// The utilities a colour class can start with, after any variants (`dark:`, `hover:`, ...).
const COLOUR_UTILITY =
  '^(?:.*:)?!?(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|shadow|inset-shadow|divide|fill|stroke|from|via|to|decoration|accent|caret|placeholder)';
const COLOUR_MESSAGE =
  'A colour outside the theme: use a token (docs/agents/ui-guidelines.md, Styles).';
// Tailwind's palette and Nuxt UI's colour names, whose numbered shades are hardcoded colours.
const PALETTE =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|primary|secondary|success|info|warning|error';
export const COLOUR_RULE = 'better-tailwindcss/no-restricted-classes';

// `eslint-comments/no-restricted-disable` sees only script comments; this reports the template's
// `<!-- eslint-disable... -->` comments that would switch the colour rule off (by name, or all
// rules at once).
const noTemplateColourDisable = {
  meta: {
    type: 'problem',
    messages: { restricted: `Disabling '${COLOUR_RULE}' is not allowed.` },
    schema: [],
  },
  create(context) {
    const directive = /^\s*eslint-disable(?:-line|-next-line)?(?:\s+(.*?))?\s*(?:--.*)?$/s;
    return {
      Program() {
        const fragment = context.sourceCode.parserServices.getDocumentFragment?.();
        for (const comment of fragment?.comments ?? []) {
          const rules = comment.type === 'HTMLComment' && directive.exec(comment.value);
          if (rules && (!rules[1] || rules[1].includes(COLOUR_RULE))) {
            context.report({ loc: comment.loc, messageId: 'restricted' });
          }
        }
      },
    };
  },
};

/**
 * The colour rule for one app: `files` and `ignores` as in a flat config entry, `cwd` the app's
 * directory and `entryPoint` its Tailwind stylesheet, both as file URLs so the config works from
 * the repository root and from the app's own directory.
 */
export function themeColours({ files, ignores = [], cwd, entryPoint }) {
  return {
    files,
    ignores,
    plugins: {
      'better-tailwindcss': betterTailwind,
      '@eslint-community/eslint-comments': eslintComments,
      local: { rules: { 'no-template-colour-disable': noTemplateColourDisable } },
    },
    settings: {
      'better-tailwindcss': {
        cwd: fileURLToPath(cwd),
        entryPoint: fileURLToPath(entryPoint),
        selectors: {
          extends: [
            { kind: 'attribute', name: '^v-bind:ui$', match: [{ type: 'objectValues' }] },
            {
              kind: 'variable',
              name: '.*',
              match: [
                { type: 'strings' },
                { type: 'objectValues' },
                // `computed(() => '…')` and other class strings a function returns.
                {
                  type: 'anonymousFunctionReturn',
                  match: [{ type: 'strings' }, { type: 'objectValues' }],
                },
              ],
            },
            { kind: 'callee', name: '^h$', match: [{ type: 'objectValues', path: '^class$' }] },
            {
              kind: 'callee',
              name: '^computed$',
              match: [
                {
                  type: 'anonymousFunctionReturn',
                  match: [{ type: 'strings' }, { type: 'objectValues' }],
                },
              ],
            },
          ],
        },
      },
    },
    rules: {
      [COLOUR_RULE]: [
        'error',
        {
          restrict: [
            {
              pattern: `${COLOUR_UTILITY}-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?$`,
              message: COLOUR_MESSAGE,
            },
            { pattern: `${COLOUR_UTILITY}-(?:black|white)(?:/\\d+)?$`, message: COLOUR_MESSAGE },
            {
              pattern: `${COLOUR_UTILITY}-\\[[^\\]]*(?:#[0-9a-fA-F]{3,8}|rgba?\\(|hsla?\\(|oklch\\(|color-mix\\()`,
              message: COLOUR_MESSAGE,
            },
            // A shade through its variable: `bg-(--color-red-500)`, `bg-[var(--ui-color-neutral-400)]`.
            {
              pattern: `${COLOUR_UTILITY}-[[(][^\\])]*--(?:ui-)?color-(?:${PALETTE})-\\d`,
              message: COLOUR_MESSAGE,
            },
          ],
        },
      ],
      '@eslint-community/eslint-comments/no-restricted-disable': ['error', COLOUR_RULE],
      'local/no-template-colour-disable': 'error',
    },
  };
}
