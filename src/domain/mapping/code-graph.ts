/** Either end can be a folder, a file, or something inside a file. */
export interface CodeDependency {
  readonly source: string;
  readonly target: string;
}

/** Paths are relative to the mapped folder and use `/`. */
export interface CodeGraph {
  readonly files: readonly string[];
  /** Paths below files, such as `cart.ts/Cart/total()`. */
  readonly symbols: readonly string[];
  readonly dependencies: readonly CodeDependency[];
  /** Files that only re-export others. Their folder's diagram leaves them out. */
  readonly barrels: ReadonlySet<string>;
}
