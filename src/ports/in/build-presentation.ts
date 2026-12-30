export interface BuildPresentationRequest {
  readonly rootName: string;
  readonly outputPath: string;
}

export interface BuildPresentationResult {
  readonly warnings: readonly string[];
}

export interface BuildPresentation {
  execute(request: BuildPresentationRequest): Promise<BuildPresentationResult>;
}
