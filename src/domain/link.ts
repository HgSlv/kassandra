/** A node of a parent diagram that links to a child diagram. */
export interface Link {
  readonly parentName: string;
  readonly nodeIndex: number;
  readonly childName: string;
  /** `label` when a node label names the child; `fallback` when the child was assigned by size. */
  readonly via: 'label' | 'fallback';
}
