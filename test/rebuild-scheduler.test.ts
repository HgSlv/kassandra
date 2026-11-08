import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isWatchedFile, RebuildScheduler } from '../src/interface/dev/rebuild-scheduler';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A build that stays running until `finish()` is called, counting how often it started. */
class ControlledBuild {
  starts = 0;
  private finishCurrent: (() => void) | undefined;

  readonly run = (): Promise<void> => {
    this.starts += 1;
    return new Promise((resolve) => {
      this.finishCurrent = resolve;
    });
  };

  finish(): void {
    this.finishCurrent?.();
    this.finishCurrent = undefined;
  }
}

describe('isWatchedFile', () => {
  it('watches .mmd sources and kassandra.json, in any subdirectory', () => {
    assert.equal(isWatchedFile('main.mmd'), true);
    assert.equal(isWatchedFile('nested/Internet Banking System.mmd'), true);
    assert.equal(isWatchedFile('kassandra.json'), true);
  });

  it('ignores other files, including editor swap files', () => {
    assert.equal(isWatchedFile('notes.md'), false);
    assert.equal(isWatchedFile('main.mmd.swp'), false);
    assert.equal(isWatchedFile('other.json'), false);
  });

  it('rebuilds when the platform does not report a file name', () => {
    assert.equal(isWatchedFile(null), true);
  });
});

describe('RebuildScheduler', () => {
  it('debounces a burst of requests into one build', async () => {
    const build = new ControlledBuild();
    const scheduler = new RebuildScheduler(build.run, 20);

    scheduler.request();
    await wait(5);
    scheduler.request();
    scheduler.request();
    await wait(40);

    assert.equal(build.starts, 1);
    build.finish();
    await scheduler.close();
  });

  it('queues exactly one follow-up build for requests made during a build', async () => {
    const build = new ControlledBuild();
    const scheduler = new RebuildScheduler(build.run, 5);

    scheduler.request();
    await wait(20);
    assert.equal(build.starts, 1);

    scheduler.request();
    await wait(20);
    scheduler.request();
    await wait(20);
    assert.equal(build.starts, 1, 'no build starts while one is running');

    build.finish();
    await wait(5);
    assert.equal(build.starts, 2);

    build.finish();
    await scheduler.idle();
    assert.equal(build.starts, 2);
    await scheduler.close();
  });

  it('close waits for the running build and drops pending requests', async () => {
    const build = new ControlledBuild();
    const scheduler = new RebuildScheduler(build.run, 5);

    scheduler.request();
    await wait(20);
    scheduler.request();
    await wait(20);

    let closed = false;
    const closing = scheduler.close().then(() => {
      closed = true;
    });
    await wait(5);
    assert.equal(closed, false);

    build.finish();
    await closing;
    scheduler.request();
    await wait(20);
    assert.equal(build.starts, 1);
  });
});
