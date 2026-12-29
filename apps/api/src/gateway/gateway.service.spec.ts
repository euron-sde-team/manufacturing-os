import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ROLES } from '@mos/shared';
import { GatewayService } from './gateway.service';
import type { AuthUser } from '../auth/auth.types';

const user: AuthUser = {
  id: 'u1',
  email: 'manager@alpha.local',
  name: 'Manager',
  role: ROLES.SITE_MANAGER,
  orgId: 'org_alpha',
  siteIds: ['site_pune'],
  active: true,
};

function makeService() {
  const jwt = new JwtService({ secret: 'test-secret' });
  const token = jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role, orgId: user.orgId, siteIds: user.siteIds });
  return { service: new GatewayService(jwt), jwt, token };
}

describe('GatewayService', () => {
  it('verifies a valid JWT and rejects bad or missing tokens', () => {
    const { service, token } = makeService();
    expect(service.verifyToken(token)).toMatchObject({ id: 'u1', orgId: 'org_alpha' });
    expect(service.verifyToken('Bearer ' + token)).toMatchObject({ id: 'u1' });
    expect(service.verifyToken('garbage')).toBeNull();
    expect(service.verifyToken('')).toBeNull();
  });

  it('computes org and site rooms from the JWT claims', () => {
    const { service } = makeService();
    expect(service.roomsFor(user)).toEqual(['org:org_alpha', 'site:site_pune']);
    expect(service.roomsFor({ ...user, orgId: null, siteIds: [] })).toEqual([]);
  });

  it('canJoinSite only permits sites in the user claims', () => {
    const { service } = makeService();
    expect(service.canJoinSite(user, 'site_pune')).toBe(true);
    expect(service.canJoinSite(user, 'site_nashik')).toBe(false);
    // A user with no site claims but matching org may join a site of that org.
    expect(service.canJoinSite({ ...user, siteIds: [] }, 'site_pune', 'org_alpha')).toBe(true);
    expect(service.canJoinSite({ ...user, siteIds: [] }, 'site_pune', 'org_other')).toBe(false);
  });

  it('publish fans out to org and site rooms', () => {
    const { service } = makeService();
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    service.attach({ to } as never);
    service.publish({ type: 'work_order.transitioned', orgId: 'org_alpha', siteId: 'site_pune', entityType: 'workOrder', entityId: 'wo1' });
    expect(to).toHaveBeenCalledWith('org:org_alpha');
    expect(to).toHaveBeenCalledWith('site:site_pune');
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('resolves via Nest DI with a real JwtModule (regression: missing @Injectable)', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'di-test-secret' })],
      providers: [GatewayService],
    }).compile();
    const service = moduleRef.get(GatewayService);
    const jwt = moduleRef.get(JwtService);
    const token = jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role, orgId: user.orgId, siteIds: user.siteIds });
    expect(service.verifyToken(token)).toMatchObject({ id: 'u1', orgId: 'org_alpha' });
    await moduleRef.close();
  });

  it('publish is a no-op before attach', () => {
    const { service } = makeService();
    expect(() => service.publish({ type: 'x', entityType: 't', entityId: '1' })).not.toThrow();
  });
});
