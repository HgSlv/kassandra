/** The parsed JSON, unchecked, or undefined when there is no manifest. */
export interface LinkManifestSource {
  load(): Promise<unknown>;
}
