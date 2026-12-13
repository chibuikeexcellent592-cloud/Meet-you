# MEET YOU Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Privilege Isolation**: No user may set `role: 'admin'` or `role: 'founder'` on `users/{uid}` or create/modify documents in `admins/{uid}`. Only a verified Founder (`chibuikeexcellent592@gmail.com` with `email_verified == true` or `admins/{uid}.role == 'founder'`) can manage `admins` and `platformConfig`.
2. **PII Segregation**: Email addresses, phone numbers, and session lists reside strictly inside `users/{uid}/private/info` and are readable only by the owner or verified administrators.
3. **Conversation Master Gate**: Reading or writing `conversations/{convId}/messages/{msgId}` requires verified membership in `conversations/{convId}/members/{request.auth.uid}`. Platform admins cannot read private 1-on-1 message collections arbitrarily; moderation operates via explicit `reports` containing reporter-submitted excerpts.
4. **Terminal State & Audit Immutability**: `auditLogs` are append-only (`update` and `delete` denied). Resolved/dismissed `reports` cannot be altered by non-admins.
5. **Temporal & Structural Integrity**: Document IDs match `^[a-zA-Z0-9_-]{1,128}$`, strings have explicit `.size()` bounds, arrays are bounded, and `createdAt`/`updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Self-Promotion on Signup**: `create /users/attacker` with `{ role: "founder", accountStatus: "active", ... }` -> DENIED (`role == 'user'` required).
2. **Self-Promotion on Profile Update**: `update /users/attacker` with `{ role: "admin" }` -> DENIED (`affectedKeys().hasOnly(...)` blocks `role`).
3. **Banned User Self-Restore**: `update /users/bannedUser` (where `existing.accountStatus == 'banned'`) with `{ accountStatus: "active" }` -> DENIED.
4. **Shadow Field Injection**: `create /users/u1/contacts/u2` with extra `{ isSuperAdmin: true }` -> DENIED (`hasOnly` blocks unknown fields).
5. **PII Snooping**: `get /users/victim/private/info` signed in as `attacker` -> DENIED.
6. **Admin Email Spoof**: Signed in as `chibuikeexcellent592@gmail.com` with `email_verified: false` reading `/auditLogs` -> DENIED.
7. **Unauthorized Message Read**: `get /conversations/c1/messages/m1` signed in as non-member `outsider` -> DENIED.
8. **Sender Impersonation**: `create /conversations/c1/messages/m1` with `{ senderId: "victim", ... }` -> DENIED (`senderId == request.auth.uid` enforced).
9. **Announcement Only Bypass**: Member with `role: 'member'` sending message in group where `onlyAdminsPost == true` -> DENIED.
10. **Audit Log Tampering**: `delete /auditLogs/log1` or `update /auditLogs/log1` even by an admin -> DENIED (`allow update, delete: if false`).
11. **ID Poisoning**: `create /reports/<2000-char-id>` -> DENIED (`isValidId` max 128 chars).
12. **Client Timestamp Forgery**: `create /statuses/s1` with backdated `createdAt` (`!= request.time`) -> DENIED.
