# ArogyaFlow OPD — Firestore Security Specification

## 1. Data Invariants
1. **Strict Workspace Ownership (No Blanket Reads)**: Every document in `opdRooms`, `opdTokens`, and `shiftReports` belongs to an authenticated verified user (`ownerId == request.auth.uid`). Both `get` and `list` rules enforce `resource.data.ownerId == request.auth.uid || isAdmin()`.
2. **Referential Integrity on Tokens**: An `opdTokens` document cannot be created or reassigned to a non-existent `opdRooms` document, nor to a room belonging to another hospital coordinator (`exists()` + `get().data.ownerId == request.auth.uid`).
3. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can never change after document creation. All `createdAt` (on create) and `updatedAt` (on create/update) values must equal `request.time`.
4. **Terminal State Locking**: Once an `opdTokens` document reaches `status == 'completed'` or `status == 'cancelled'`, non-admin updates are permanently denied.
5. **Strict Action-Based Updates**: Every update matches a named action with `affectedKeys().hasOnly(...)` and runs the full `isValid[Entity](incoming())` blueprint validator.
6. **Zero Privilege Escalation & Verified Identity**: Users cannot write to `/admins`, cannot inject `role` or `isAdmin` fields into `/users/{userId}`, and all writes require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Room Create**: User A attempts to create an `opdRooms` doc with `ownerId: "user_b_uid"`. -> Expected: `PERMISSION_DENIED`.
2. **Ghost / Shadow Field Injection**: User A attempts to create `users/{uid}` with an extra field `isAdmin: true` or `role: "superadmin"`. -> Expected: `PERMISSION_DENIED`.
3. **Orphaned Token Reference**: User A attempts to create an `opdTokens` doc referencing `roomId: "nonexistent_room_999"`. -> Expected: `PERMISSION_DENIED`.
4. **Cross-Tenant Room Hijack**: User A attempts to create an `opdTokens` doc referencing a valid `roomId` owned by User B. -> Expected: `PERMISSION_DENIED`.
5. **Path Variable ID Poisoning**: User A attempts to create `/opdRooms/invalid$id..with..slashes` or a 200-char ID. -> Expected: `PERMISSION_DENIED`.
6. **Unverified Email Admin Spoof**: Attacker signs in with `email: "rizulrathore05@gmail.com"` and `email_verified: false` and tries to read User B's tokens. -> Expected: `PERMISSION_DENIED`.
7. **Terminal State Tampering**: User A attempts to change an `opdTokens` doc with `status: "completed"` back to `status: "waiting"`. -> Expected: `PERMISSION_DENIED`.
8. **Value Poisoning on Allowed Update Key**: User A updates `priority` on a waiting token to `"super_vip"` (invalid enum) or a 1MB string in `aiSummary`. -> Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: User A attempts to create an `opdTokens` doc with a backdated `createdAt` instead of `request.time`. -> Expected: `PERMISSION_DENIED`.
10. **Unbounded Array Resource Exhaustion**: User A attempts to submit `aiVitalsChecklist` with 12 entries (limit is 6) or a non-string first element (`[123]`). -> Expected: `PERMISSION_DENIED`.
11. **Immutable Field Mutation**: User A attempts to mutate `ownerId` or `createdAt` during an `opdRooms` status update. -> Expected: `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: User B attempts to list `/opdTokens` without filtering to `ownerId == user_b_uid` or attempts to `get` User A's `/users/{userA}` profile. -> Expected: `PERMISSION_DENIED`.
