/**
 * What a `.vue` module is to tools that cannot read single-file components, such as type-aware
 * lint: a component without its props. `vue-tsc` resolves the real file and never reads this.
 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue';

  const component: DefineComponent;
  export default component;
}
