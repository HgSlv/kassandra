export interface PresentationWriter {
  write(outputPath: string, svg: string): Promise<void>;
}
