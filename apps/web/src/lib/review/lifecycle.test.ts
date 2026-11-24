import { describe, expect, it } from 'vitest';
import { abandonedAttemptAction, EXECUTION_LEASE_MS, MAX_EXECUTION_MS } from './lifecycle';

const started = new Date('2026-11-24T00:00:00.000Z');

describe('abandoned execution attempts', () => {
  it('leaves a live reservation alone', () => {
    expect(
      abandonedAttemptAction({ state: 'reserved', commandsStarted: false, heartbeatAt: started }, new Date(started.getTime() + 1_000), EXECUTION_LEASE_MS),
    ).toBeNull();
  });

  it('releases a stale reservation that never marked commands', () => {
    expect(
      abandonedAttemptAction(
        { state: 'reserved', commandsStarted: false, heartbeatAt: started },
        new Date(started.getTime() + EXECUTION_LEASE_MS),
        EXECUTION_LEASE_MS,
      ),
    ).toBe('release');
  });

  it('does not replay a stale attempt once commands may have started', () => {
    const now = new Date(started.getTime() + EXECUTION_LEASE_MS);
    expect(abandonedAttemptAction({ state: 'running', commandsStarted: true, heartbeatAt: started }, now, EXECUTION_LEASE_MS)).toBe('uncertain');
    expect(abandonedAttemptAction({ state: 'reserved', commandsStarted: true, heartbeatAt: started }, now, EXECUTION_LEASE_MS)).toBe('uncertain');
    expect(abandonedAttemptAction({ state: 'running', commandsStarted: false, heartbeatAt: started }, now, EXECUTION_LEASE_MS)).toBe('uncertain');
  });

  it('keeps a running attempt whose heartbeat is fresh, even if it started earlier', () => {
    const now = new Date('2026-11-24T02:00:00.000Z');
    expect(
      abandonedAttemptAction(
        {
          state: 'running',
          commandsStarted: true,
          heartbeatAt: new Date(now.getTime() - 5_000),
          commandMarkedAt: new Date(now.getTime() - 30 * 60 * 1000),
        },
        now,
        EXECUTION_LEASE_MS,
        60 * 60 * 1000,
      ),
    ).toBeNull();
  });

  it('closes a heartbeating attempt that passed the hard time bound', () => {
    const now = new Date('2026-11-24T02:00:00.000Z');
    expect(
      abandonedAttemptAction(
        {
          state: 'running',
          commandsStarted: true,
          heartbeatAt: new Date(now.getTime() - 1_000),
          commandMarkedAt: new Date(now.getTime() - MAX_EXECUTION_MS),
        },
        now,
        EXECUTION_LEASE_MS,
      ),
    ).toBe('uncertain');
  });

  it('does not reopen a terminal attempt', () => {
    const now = new Date(started.getTime() + EXECUTION_LEASE_MS * 2);
    for (const state of ['succeeded', 'failed', 'blocked', 'uncertain']) {
      expect(abandonedAttemptAction({ state, commandsStarted: true, heartbeatAt: started }, now, EXECUTION_LEASE_MS)).toBeNull();
    }
  });
});
