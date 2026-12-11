/**
 * Security Rule Verification Suite — ArogyaFlow OPD
 * Verifies all 12 "Dirty Dozen" adversarial payloads and valid workflow mutations
 * against firestore.rules when run against the Firebase Emulator Suite.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'ALLOW' | 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
  invariant: string;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on Room Create',
    collection: 'opdRooms',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'victim_uid', roomNumber: '101', department: 'Cardiology' },
    invariant: 'incoming().ownerId == request.auth.uid',
  },
  {
    id: 'DD-02',
    name: 'Shadow Field Privilege Escalation on User Profile',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'attacker_uid', displayName: 'Staff', isAdmin: true, role: 'admin' },
    invariant: 'data.keys().hasOnly(...) rejects shadow fields',
  },
  {
    id: 'DD-03',
    name: 'Orphaned Token Referencing Non-Existent Room',
    collection: 'opdTokens',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'user_a', roomId: 'missing_room_999', tokenNumber: 'GM-901' },
    invariant: 'exists(/opdRooms/$(roomId))',
  },
  {
    id: 'DD-04',
    name: 'Cross-Tenant Room Reference on Token Create',
    collection: 'opdTokens',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'user_a', roomId: 'user_b_room_1', tokenNumber: 'GM-902' },
    invariant: 'get(/opdRooms/$(roomId)).data.ownerId == request.auth.uid',
  },
  {
    id: 'DD-05',
    name: 'Path Variable ID Poisoning',
    collection: 'opdRooms',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { docId: 'bad$id!' + 'x'.repeat(140) },
    invariant: 'isValidId(roomId) enforces ^[a-zA-Z0-9_-]+$ and <= 128 chars',
  },
  {
    id: 'DD-06',
    name: 'Unverified Email Admin Spoof',
    collection: 'opdTokens',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    invariant: 'isAdmin() requires request.auth.token.email_verified == true',
  },
  {
    id: 'DD-07',
    name: 'Terminal State Tampering on Completed Token',
    collection: 'opdTokens',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'waiting' },
    invariant: "existing().status != 'completed' && existing().status != 'cancelled'",
  },
  {
    id: 'DD-08',
    name: 'Value Poisoning on Allowed Update Field',
    collection: 'opdTokens',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { priority: 'vip_override', aiSummary: 'A'.repeat(1000) },
    invariant: 'isValidOpdToken(incoming()) wraps all update actions',
  },
  {
    id: 'DD-09',
    name: 'Client Timestamp Forgery',
    collection: 'opdTokens',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    invariant: 'incoming().createdAt == request.time',
  },
  {
    id: 'DD-10',
    name: 'Unbounded Array Resource Exhaustion',
    collection: 'opdTokens',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { aiVitalsChecklist: ['1', '2', '3', '4', '5', '6', '7'] },
    invariant: 'aiVitalsChecklist.size() <= 6 && first element is string',
  },
  {
    id: 'DD-11',
    name: 'Immutable Owner Mutation on Update',
    collection: 'opdRooms',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'other_uid', status: 'break' },
    invariant: 'affectedKeys().hasOnly(...) and incoming().ownerId == existing().ownerId',
  },
  {
    id: 'DD-12',
    name: 'Cross-User List Scraping & Profile Read',
    collection: 'opdTokens',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    invariant: 'allow list checks resource.data.ownerId == request.auth.uid || isAdmin()',
  },
];
