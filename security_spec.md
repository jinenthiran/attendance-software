# Firestore Security Specification

## Data Invariants
1. Every document under `/users/{userId}/**` belongs exclusively to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Every document stores an immutable `uid` equal to `userId` and `request.auth.uid`.
3. Every `createdAt` timestamp must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time`.
4. All string lengths, array sizes (`presentDays.size() <= 31`), and enum values are strictly bounded.
5. No shadow/extra fields are allowed (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update).
6. Document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1/customers/c1`.
2. Unverified email (`email_verified == false`) attempting to create a customer record.
3. Cross-tenant read/list of `/users/u2/customers` by `u1`.
4. Identity spoofing: `u1` creating `/users/u1/customers/c1` with `uid: "u2"`.
5. Shadow field injection: creating customer with extra `isAdmin: true`.
6. Oversized string DoS: `fullAddress` with 2,000 characters (`> 400`).
7. Unbounded array injection: `presentDays` with 50 items (`> 31`).
8. Timestamp forgery: `createdAt` set to client date instead of `request.time`.
9. Immutable field mutation: updating `uid` or `createdAt` on an existing customer.
10. Invalid document ID poisoning: `/users/u1/customers/bad$id..` (`!isValidId`).
11. Invalid enum status: setting customer `status: "Deleted"` instead of `Active`/`Inactive`.
12. Terminal report tampering: attempting to update an immutable `GeneratedReport` record.
