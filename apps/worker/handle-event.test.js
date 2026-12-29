import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleEvent } from './handle-event.js';

describe('handleEvent', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('logs important event types', () => {
    handleEvent({ type: 'inspection.failed', orgId: 'org1', siteId: 's1', entityType: 'inspection', entityId: 'i1' });
    expect(console.log).toHaveBeenCalledTimes(1);
    expect(console.log.mock.calls[0][0]).toContain('inspection.failed');
  });

  it('ignores routine events', () => {
    handleEvent({ type: 'stock.movement', orgId: 'org1', entityType: 'stockMovement', entityId: 'm1' });
    expect(console.log).not.toHaveBeenCalled();
  });

  it('never throws on malformed input', () => {
    expect(() => handleEvent(null)).not.toThrow();
    expect(() => handleEvent({})).not.toThrow();
    expect(() => handleEvent({ type: 42 })).not.toThrow();
  });
});
