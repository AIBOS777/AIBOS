// D-07(c): no AI agent may approve. Phase 2 has no approval feature yet; this proves the
// enforcement helper that every future approval path must call already refuses agents.

import { describe, expect, it } from 'vitest';
import { ApprovalNotAllowedError, assertCanDecideApproval, can, PERMISSIONS, type Subject } from '@aibos/permissions';

const agentWithGrant: Subject = {
  kind: 'agent',
  agentId: 7,
  // Even if approval.decide were granted to an agent by mistake...
  permissions: new Set([PERMISSIONS.APPROVAL_DECIDE, PERMISSIONS.PERMISSION_CHANGE, PERMISSIONS.BUSINESS_READ]),
};
const system: Subject = { kind: 'system', name: 'scheduler', permissions: new Set([PERMISSIONS.APPROVAL_DECIDE]) };
const founder: Subject = {
  kind: 'user',
  userId: 1,
  isFounder: true,
  permissions: new Set([PERMISSIONS.APPROVAL_DECIDE]),
};

describe('agents can never approve', () => {
  it('an agent holding approval.decide is still refused by the permission check', () => {
    expect(can(agentWithGrant, PERMISSIONS.APPROVAL_DECIDE)).toBe(false);
    expect(can(agentWithGrant, PERMISSIONS.PERMISSION_CHANGE)).toBe(false);
    // Ordinary permissions still work for agents, so the refusal is specific.
    expect(can(agentWithGrant, PERMISSIONS.BUSINESS_READ)).toBe(true);
  });

  it('assertCanDecideApproval throws for agents and system identities', () => {
    expect(() => assertCanDecideApproval(agentWithGrant)).toThrow(ApprovalNotAllowedError);
    expect(() => assertCanDecideApproval(system)).toThrow(ApprovalNotAllowedError);
  });

  it('an agent cannot approve its own request', () => {
    expect(() => assertCanDecideApproval(agentWithGrant, { requestedByType: 'agent', requestedById: 7 })).toThrow(
      ApprovalNotAllowedError,
    );
  });

  it('a human with approval.decide may approve, but not their own request', () => {
    expect(() => assertCanDecideApproval(founder, { requestedByType: 'agent', requestedById: 7 })).not.toThrow();
    expect(() => assertCanDecideApproval(founder, { requestedByType: 'user', requestedById: 1 })).toThrow(ApprovalNotAllowedError);
  });

  it('a human without approval.decide is refused', () => {
    const viewer: Subject = { kind: 'user', userId: 2, isFounder: false, permissions: new Set([PERMISSIONS.BUSINESS_READ]) };
    expect(() => assertCanDecideApproval(viewer)).toThrow(ApprovalNotAllowedError);
  });
});
