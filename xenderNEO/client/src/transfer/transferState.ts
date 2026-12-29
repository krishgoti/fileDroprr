export type TransferLifecycleState =
  | 'CREATED'
  | 'CONNECTING'
  | 'WAITING_FOR_APPROVAL'
  | 'TRANSFERRING'
  | 'PAUSED'
  | 'INTERRUPTED'
  | 'RESUMING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

const ALLOWED_TRANSITIONS: Record<TransferLifecycleState, ReadonlySet<TransferLifecycleState>> = {
  CREATED: new Set(['CONNECTING', 'WAITING_FOR_APPROVAL', 'CANCELLED', 'FAILED']),
  CONNECTING: new Set(['WAITING_FOR_APPROVAL', 'TRANSFERRING', 'RESUMING', 'INTERRUPTED', 'FAILED', 'CANCELLED']),
  WAITING_FOR_APPROVAL: new Set(['TRANSFERRING', 'RESUMING', 'CANCELLED', 'INTERRUPTED', 'FAILED']),
  TRANSFERRING: new Set(['PAUSED', 'INTERRUPTED', 'VERIFYING', 'FAILED', 'CANCELLED']),
  PAUSED: new Set(['TRANSFERRING', 'RESUMING', 'INTERRUPTED', 'CANCELLED', 'FAILED']),
  INTERRUPTED: new Set(['CONNECTING', 'RESUMING', 'TRANSFERRING', 'FAILED', 'CANCELLED']),
  RESUMING: new Set(['TRANSFERRING', 'PAUSED', 'INTERRUPTED', 'VERIFYING', 'FAILED', 'CANCELLED']),
  VERIFYING: new Set(['COMPLETED', 'INTERRUPTED', 'RESUMING', 'FAILED', 'CANCELLED']),
  COMPLETED: new Set([]),
  FAILED: new Set(['CONNECTING', 'RESUMING', 'CREATED', 'CANCELLED']),
  CANCELLED: new Set([]),
};

export function canTransitionState(
  from: TransferLifecycleState,
  to: TransferLifecycleState,
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function transitionState(
  from: TransferLifecycleState,
  to: TransferLifecycleState,
): TransferLifecycleState {
  if (!canTransitionState(from, to)) {
    throw new Error(`Invalid transfer state transition: ${from} -> ${to}`);
  }
  return to;
}

export function isTerminalState(state: TransferLifecycleState): boolean {
  return state === 'COMPLETED' || state === 'CANCELLED';
}

export function isResumableState(state: TransferLifecycleState): boolean {
  return state === 'PAUSED' || state === 'INTERRUPTED' || state === 'FAILED';
}

export const LIFECYCLE_LABELS: Record<TransferLifecycleState, string> = {
  CREATED: 'Prepared',
  CONNECTING: 'Connecting',
  WAITING_FOR_APPROVAL: 'Waiting for Approval',
  TRANSFERRING: 'Transferring',
  PAUSED: 'Paused',
  INTERRUPTED: 'Interrupted — Ready to Resume',
  RESUMING: 'Resuming Missing Chunks',
  VERIFYING: 'Verifying SHA-256',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};
