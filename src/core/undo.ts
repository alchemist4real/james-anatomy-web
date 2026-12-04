import type { UndoSnapshot } from '../types';

const MAX_UNDO_SNAPSHOTS = 50;

export class UndoStack {
  private stack: UndoSnapshot[] = [];

  get length(): number {
    return this.stack.length;
  }

  isEmpty(): boolean {
    return this.stack.length === 0;
  }

  push(snapshot: UndoSnapshot): void {
    this.stack.push(snapshot);
    if (this.stack.length > MAX_UNDO_SNAPSHOTS) {
      this.stack.shift();
    }
  }

  pop(): UndoSnapshot | undefined {
    return this.stack.pop();
  }

  removeCardSnapshots(cardId: string): void {
    this.stack = this.stack.filter((s) => s.cardId !== cardId);
  }

  clear(): void {
    this.stack = [];
  }
}
