import * as path from 'path';
import { LINK_MANIFEST_FILE } from '../../domain';
import { DIAGRAM_EXTENSION } from '../../infrastructure';

/** Whether a change to this watched file should trigger a rebuild; an unknown name (null) does. */
export function isWatchedFile(filename: string | null): boolean {
  if (filename === null) {
    return true;
  }
  const basename = path.basename(filename);
  return basename.endsWith(DIAGRAM_EXTENSION) || basename === LINK_MANIFEST_FILE;
}

/**
 * Debounces rebuild requests and runs one build at a time: requests arriving during a build
 * queue exactly one follow-up build.
 */
export class RebuildScheduler {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private followUpQueued = false;
  private closed = false;

  constructor(
    private readonly build: () => Promise<void>,
    private readonly debounceMs: number
  ) {}

  request(): void {
    if (this.closed) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.start(), this.debounceMs);
  }

  /** Resolves once no build is running or queued. */
  async idle(): Promise<void> {
    while (this.running) {
      await this.running;
    }
  }

  /** Drops pending requests and waits for the running build to finish. */
  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    this.followUpQueued = false;
    await this.idle();
  }

  private start(): void {
    if (this.running) {
      this.followUpQueued = true;
      return;
    }
    this.running = this.runUntilSettled();
  }

  private async runUntilSettled(): Promise<void> {
    try {
      do {
        this.followUpQueued = false;
        await this.build();
      } while (this.followUpQueued && !this.closed);
    } finally {
      this.running = undefined;
    }
  }
}
