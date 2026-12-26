declare module '*/spec/layout.yaml' {
  const layout: import('./types').AppLayout;
  export default layout;
}

declare module '*/spec/layout.yaml?layouts' {
  /** What the app is called in package.json. */
  export const app: string;
  /** The layout with each of `themes`; empty when they all share one. */
  export const layouts: { name: string; layout: import('./types').AppLayout }[];
}

declare module '*/spec/layout.yaml?themes' {
  /** `themes` of the layout as stylesheets; empty when there is nothing to choose. */
  const themes: { name: string; css: string; font: string | null }[];
  export default themes;
}
