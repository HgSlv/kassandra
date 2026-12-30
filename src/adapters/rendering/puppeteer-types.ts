/** Puppeteer is ESM-only, so this CommonJS package must import its types in `import` mode. */
export type { Browser, LaunchOptions, Page } from 'puppeteer' with { 'resolution-mode': 'import' };
