/** Relative to the mapped folder, always with `/`, and reaching into files: `cart.ts/Cart/total()`. */
export type CodePath = string;

export interface CodeDependency {
  readonly source: CodePath;
  readonly target: CodePath;
}

export interface CodeGraph {
  readonly files: readonly CodePath[];
  readonly symbols: readonly CodePath[];
  readonly dependencies: readonly CodeDependency[];
  /** Files that only re-export others. */
  readonly barrels: ReadonlySet<CodePath>;
}
