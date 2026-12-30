export type Check =
  | 'shown'
  | 'inside'
  | 'centre'
  | 'fit'
  | 'fill'
  | 'scroll'
  | 'nesting'
  | 'opacity'
  | 'cutoff'
  | 'label'
  | 'pixel'
  | 'pointer'
  | 'reveal'
  | 'bleed'
  | 'chrome';

export interface Failure {
  readonly check: Check;
  readonly detail: string;
}
