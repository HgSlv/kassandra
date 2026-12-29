/** A node of a parent diagram that links to a child diagram. */
export interface Link {
  readonly parentName: string;
  readonly nodeIndex: number;
  readonly childName: string;
  /** `manifest` when declared in kassandra.json; `label` when a node label names the child. */
  readonly via: 'label' | 'manifest';
}

/** Explicit link targets by diagram name, then node index. */
export type ExplicitLinks = ReadonlyMap<string, ReadonlyMap<number, string>>;
