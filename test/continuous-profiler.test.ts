import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';

import { Profile } from 'pprof-format';
import { ContinuousProfiler } from '../src/profilers/continuous-profiler.js';
import { Profiler } from '../src/profilers/profiler.js';
import { ProfileExport, ProfileExporter } from '../src/profile-exporter.js';

class FakeProfiler implements Profiler<void> {
  public stopped = false;
  public profileCallsAfterStop = 0;

  getLabels(): Record<string, number | string> {
    return {};
  }

  setLabels(): void {}

  wrapWithLabels(): void {}

  start(): void {
    this.stopped = false;
  }

  stop(): ProfileExport | null {
    this.stopped = true;
    return null;
  }

  profile(): ProfileExport {
    if (this.stopped) {
      this.profileCallsAfterStop++;
      throw new Error('Heap profiler is not enabled');
    }
    return {
      profile: new Profile(),
      startedAt: new Date(),
      stoppedAt: new Date(),
    };
  }
}

const noopExporter: ProfileExporter = {
  export: () => Promise.resolve(),
};

describe('ContinuousProfiler', () => {
  it('does not run a queued profiling round after stop()', async () => {
    const flushIntervalMs = 10;
    const profiler = new FakeProfiler();
    const continuous = new ContinuousProfiler<void>({
      exporter: noopExporter,
      flushIntervalMs,
      profiler,
      startArgs: undefined,
    });

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      continuous.start();

      // This timer has the same delay and is created after the profiler's
      // timer, so it fires right after it. The profiling round is then queued
      // in setImmediate but has not run yet.
      let stopping: Promise<void> | undefined;
      setTimeout(() => {
        stopping = continuous.stop();
      }, flushIntervalMs);

      await sleep(flushIntervalMs * 5);
      await stopping;

      assert.ok(stopping, 'stop() should have been called');
      assert.equal(profiler.profileCallsAfterStop, 0);
      assert.deepEqual(unhandled, []);
      assert.equal(
        (continuous as unknown as { timer: unknown }).timer,
        undefined
      );
    } finally {
      process.off('unhandledRejection', onUnhandled);
      await continuous.stop();
    }
  });
});
