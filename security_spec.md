# Security Specification — Açaí da Morango

## 1. Data Invariants
1. **Admin-Only Catalog & Store Configuration**: Only verified administrators (`isAdmin()`) can create, update, or delete `storeSettings`, `categories`, `products`, `toppings`, `promotions`, and `deliveryZones`. The sole exception is a tightly bounded customer checkout update on `/products/{productId}` where `active == true && trackStock == true`, restricting `affectedKeys()` strictly to `['stockQuantity', 'updatedAt']`, requiring `0 <= incoming.stockQuantity < existing.stockQuantity` and decrement `<= 50`.
2. **PII Isolation on Orders**: `orders` documents contain customer PII (`customerName`, `customerPhone`, street address). Blanket `read` or `list` is strictly forbidden; only `isAdmin()` or the authenticated `customerUid == request.auth.uid` can read orders.
3. **Order Integrity**: Every created `order` must have `status == 'pending'`, non-negative financial totals (`subtotal >= 0`, `deliveryFee >= 0`, `discount >= 0`, `total >= 0`), bounded `items` (`1..30`), server-enforced `createdAt == request.time`, and immutable `createdAt`/`customerUid` on updates.
4. **Private Customer Profiles**: `/users/{userId}/profile/{profileId}` is strictly readable and writable only by the matching verified user (`request.auth.uid == userId`) or an administrator, with `uid == userId` enforced inside the document payload.
5. **No Self-Assigned Admin or Manager Roles**: Standard users cannot write to `/admins/{adminUid}` or `/managers/{managerId}` or escalate privileges. Only existing admins/managers (or the bootstrapped owner email with `email_verified == true`) can manage `/admins` and `/managers`. Managers must have `email_verified == true`, `active == true`, and `managerId == emailToKey(email)`.
6. **Strict Schema & ID Guards**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every write uses `keys().hasAll(...)` and `keys().hasOnly(...)` with explicit `.size()` bounds on all strings and lists.
7. **Rio Grande do Sul (RS) Exclusivity**: Every created `order` enforces `state == 'RS'`, and delivery orders strictly validate CEP range `90000-000` to `99999-999` (`^9[0-9]{4}-?[0-9]{3}$`).
8. **Courier PII Isolation & Scoped Delivery Transitions**: `/couriers/{courierId}` contains driver phone/plate/email PII and is readable/listable only by `isAdmin()` or the verified courier whose email matches `email`. Active couriers may only toggle their own `available` status on `/couriers/{courierId}`, advance assigned orders (`courierEmail == token.email.lower()`) strictly along `pending/preparing -> delivering -> completed`, and broadcast bounded GPS coordinates (`courierLat`, `courierLng`, `courierLocationUpdatedAt`) strictly while `status == 'delivering'`.

## 2. Dirty Dozen Payloads (Adversarial Test Matrix)
1. **Unauthenticated Product Write**: Guest attempts to `create` or `update` `/products/prod1` -> `PERMISSION_DENIED`.
2. **Non-Admin StoreSettings Tampering**: Signed-in customer attempts to modify `whatsappNumber` on `/storeSettings/main` -> `PERMISSION_DENIED`.
3. **Blanket Order List Scraping**: Signed-in non-admin queries `/orders` without `where('customerUid', '==', uid)` or `where('courierEmail', '==', email)` -> `PERMISSION_DENIED`.
4. **Cross-User Order Get**: User A attempts `get(/orders/orderBelongingToUserB)` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Order**: Payload includes `isPaid: true` or `adminOverride: true` -> `PERMISSION_DENIED` (`hasOnly` rejects).
6. **Order Status Shortcutting**: Customer attempts to create an order with `status: 'completed'` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery on Order**: Client sends `createdAt` different from `request.time` -> `PERMISSION_DENIED`.
8. **Negative Total / Price Poisoning**: Client submits order with `total: -50` -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Write to `/orders/` with 200-char ID or invalid characters (`$bad!`) -> `PERMISSION_DENIED` (`isValidId`).
10. **Self-Assigned Admin / Manager Escalation**: Customer writes `/admins/{ownUid}` or `/managers/{ownEmailKey}` -> `PERMISSION_DENIED`.
11. **Unverified Email Spoofing**: Token with `email: 'wesleiwilliamemprego@gmail.com'` or active manager email and `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
12. **Unbounded Array / Payload DoS**: Product or order submitted with `> 30` items or `> 1000` char description -> `PERMISSION_DENIED`.
13. **Out-of-State Delivery Order (Non-RS)**: Order submitted with `state: 'SP'` or `cep: '01310-100'` -> `PERMISSION_DENIED`.
14. **Paused / Cross-User Manager Read**: Non-admin user attempts `list(/managers)` or `get(/managers/other_email)` -> `PERMISSION_DENIED`.
15. **Unauthorized Stock Increase / Price Tampering**: Customer attempts to increment `stockQuantity` or alter `basePrice` during checkout update on `/products/{productId}` -> `PERMISSION_DENIED`.
16. **Blanket Courier List Scraping / Self-Registration**: Non-admin attempts `list(/couriers)` without email scope or `create(/couriers/c1)` -> `PERMISSION_DENIED`.
17. **Courier Financial Tampering on Assigned Order**: Assigned courier attempts to change `total` or `deliveryFee` while updating `status` -> `PERMISSION_DENIED`.
18. **Unauthorized GPS Coordinate Tampering**: Non-assigned user or customer attempts to inject `courierLat` / `courierLng` on `/orders/{orderId}` or courier submits out-of-range coordinates (`courierLat: 999`) -> `PERMISSION_DENIED`.
