import type {
  BugFlags,
  CustomClientFn,
  InputFrame,
  SimState,
  TickCheckpoint,
} from '../types/simulation';
import { hashState } from './hasher';
import { cloneSimState, stepSimulation } from './simulation';

function cloneInput(input: InputFrame): InputFrame {
  return {
    up: Boolean(input.up),
    down: Boolean(input.down),
    left: Boolean(input.left),
    right: Boolean(input.right),
    shoot: Boolean(input.shoot),
  };
}

/**
 * In-memory per-tick checkpoint store (`frames[]`) supporting O(1) timeline scrubbing
 * and fast re-simulation from any stored tick without re-running from tick 0.
 */
export class CheckpointStore {
  private frameList: TickCheckpoint[] = [];
  private tickToIndex = new Map<number, number>();
  private readonly maxFrames: number | undefined;

  constructor(maxFrames?: number) {
    if (maxFrames !== undefined && (!Number.isInteger(maxFrames) || maxFrames <= 0)) {
      throw new RangeError('maxFrames must be a positive integer when specified');
    }
    this.maxFrames = maxFrames;
  }

  /** Ordered list of stored tick checkpoints in memory. */
  get frames(): readonly TickCheckpoint[] {
    return this.frameList;
  }

  /** Number of checkpoints currently retained in memory. */
  get size(): number {
    return this.frameList.length;
  }

  /**
   * Hashes `state` via 32-bit FNV-1a, deep-clones the snapshot, and stores it in `frames[]`.
   * If a checkpoint for `state.tick` already exists, it updates that slot in place.
   */
  record(state: SimState, input?: InputFrame): TickCheckpoint {
    const clonedState = cloneSimState(state);
    const checkpoint: TickCheckpoint = {
      tick: clonedState.tick,
      hash: hashState(clonedState),
      state: clonedState,
      ...(input !== undefined ? { input: cloneInput(input) } : {}),
    };

    const existingIdx = this.tickToIndex.get(checkpoint.tick);
    if (existingIdx !== undefined) {
      this.frameList[existingIdx] = checkpoint;
      return checkpoint;
    }

    const lastFrame = this.frameList[this.frameList.length - 1];
    if (!lastFrame || checkpoint.tick > lastFrame.tick) {
      this.frameList.push(checkpoint);
      this.tickToIndex.set(checkpoint.tick, this.frameList.length - 1);
    } else {
      // Maintain ascending tick order if an out-of-order tick is inserted
      let insertIdx = this.frameList.findIndex((f) => f.tick > checkpoint.tick);
      if (insertIdx === -1) {
        insertIdx = this.frameList.length;
      }
      this.frameList.splice(insertIdx, 0, checkpoint);
      this.rebuildIndexMap();
    }

    if (this.maxFrames !== undefined && this.frameList.length > this.maxFrames) {
      const overflow = this.frameList.length - this.maxFrames;
      this.frameList.splice(0, overflow);
      this.rebuildIndexMap();
    }

    return checkpoint;
  }

  /** O(1) lookup of a checkpoint by tick number for instant timeline scrubbing. */
  getFrame(tick: number): TickCheckpoint | undefined {
    const idx = this.tickToIndex.get(tick);
    return idx !== undefined ? this.frameList[idx] : undefined;
  }

  /** O(1) lookup returning a fresh deep-cloned `SimState` snapshot at `tick`. */
  getStateSnapshot(tick: number): SimState | undefined {
    const frame = this.getFrame(tick);
    return frame ? cloneSimState(frame.state) : undefined;
  }

  /** O(1) lookup of the 8-character FNV-1a hex hash recorded at `tick`. */
  getHash(tick: number): string | undefined {
    return this.getFrame(tick)?.hash;
  }

  /** Removes all stored checkpoints with `frame.tick > tick`. */
  truncateAfter(tick: number): void {
    let keepLength = this.frameList.length;
    while (keepLength > 0 && this.frameList[keepLength - 1].tick > tick) {
      const removed = this.frameList[keepLength - 1];
      this.tickToIndex.delete(removed.tick);
      keepLength -= 1;
    }
    this.frameList.length = keepLength;
  }

  /**
   * Re-simulates forward from an existing checkpoint at `startTick` without re-running from tick 0,
   * recording and returning the newly hashed checkpoints.
   */
  resimulateFrom(
    startTick: number,
    inputs: readonly InputFrame[],
    bugFlags: BugFlags = {},
    customClientFn?: CustomClientFn,
  ): TickCheckpoint[] {
    let currentState = this.getStateSnapshot(startTick);
    if (!currentState) {
      throw new Error(`Checkpoint for tick ${startTick} not found in store`);
    }

    this.truncateAfter(startTick);

    const produced: TickCheckpoint[] = [];
    for (let i = 0; i < inputs.length; i += 1) {
      const frameInput = inputs[i];
      currentState = stepSimulation(currentState, frameInput, bugFlags, customClientFn);
      produced.push(this.record(currentState, frameInput));
    }

    return produced;
  }

  /** Clears all retained checkpoints from memory. */
  clear(): void {
    this.frameList = [];
    this.tickToIndex.clear();
  }

  private rebuildIndexMap(): void {
    this.tickToIndex.clear();
    for (let i = 0; i < this.frameList.length; i += 1) {
      this.tickToIndex.set(this.frameList[i].tick, i);
    }
  }
}

export function createCheckpointStore(maxFrames?: number): CheckpointStore {
  return new CheckpointStore(maxFrames);
}
