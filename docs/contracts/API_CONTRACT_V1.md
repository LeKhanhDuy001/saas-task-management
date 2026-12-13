# API Contract v1 — SaaS Task Management

**Trạng thái:** DRAFT V1; cả nhóm review/chốt trước khi code. **Backend và Frontend đều phải tuân thủ**, mọi thay đổi gửi PR. Đây là contract phát triển, không phải API đã được triển khai.

## Quy ước chung

- API base: `/api/v1`; health check: `/api/health` (công khai).
- Header: `Authorization: Bearer <accessToken>` cho API yêu cầu đăng nhập; Content-Type `application/json`.
- Đối tượng dùng UUID dạng string; thời gian ISO 8601 UTC (`2026-11-29T08:00:00Z`).
- `workspaceId` trong route mang nghĩa **tenant hiện hành** và luôn phải được xác minh trên Backend.
- Trả thành công: object JSON trực tiếp cho detail/create hoặc `{ "items": [], "page": 1, "pageSize": 20, "total": 0 }` cho danh sách.
- Trả lỗi thống nhất (Nest exception filter chuẩn hóa): `{ "code": "FORBIDDEN", "message": "...", "details": null }` và HTTP 4xx/5xx tương ứng.
- Chỉ ba role scoped Workspace: `OWNER`, `ADMIN`, `MEMBER`; `User/Guest` trong Use Case là trạng thái/actor, không phải role trong bảng `roles`.
- Gói Free/Pro và các limit là **minh họa**, sẽ chốt qua `plans` trong database.

## Endpoint tối thiểu để làm việc song song

| Phương thức | Endpoint | Quyền | Input → Output tiêu biểu |
|---|---|---|---|
| POST | `/auth/register` | Guest | `{ email, password, fullName }` → `{ id, email, isVerified }` |
| POST | `/auth/login` | Guest | `{ email, password }` → `{ accessToken, refreshToken, user }` |
| POST | `/auth/refresh` | Guest | `{ token }` (refresh JWT) → `{ accessToken, refreshToken }` |
| POST | `/auth/logout` | User | `{ token }` (refresh JWT) → `{ loggedOut: true }` |
| POST | `/auth/verify-email` | Guest | `{ token }` → `{ verified: true }` |
| POST | `/auth/forgot-password` | Guest | `{ email }` → `{ accepted: true }` |
| POST | `/auth/reset-password` | Guest | `{ token, password }` → `{ reset: true }` |
| GET | `/users/me` | User | → `{ id, email, fullName, isVerified }` |
| PATCH | `/users/me` | User | `{ fullName?, avatarUrl? }` → updated profile |
| GET | `/workspaces` | User | → `Workspace[]` |
| POST | `/workspaces` | Verified User | `{ name, slug? }` → `Workspace` (người tạo là Owner; cấp plan Free) |
| PATCH | `/workspaces/:workspaceId` | Owner/Admin | `{ name?, slug? }` → updated Workspace |
| DELETE | `/workspaces/:workspaceId` | Owner | `{ confirmation: slug }` → `{ deleted: true }`; bị từ chối nếu có hóa đơn/gói trả phí |
| GET | `/workspaces/:workspaceId/members` | Member+ | → `Member[]` |
| POST | `/workspaces/:workspaceId/invitations` | Admin+ | `{ email, role }` → `{ id, status }` |
| POST | `/invitations/accept` | Verified User | `{ token }` → `{ accepted: true, workspaceId }` |
| PATCH | `/workspaces/:workspaceId/members/:userId/role` | Owner/Admin | `{ role }` → updated member |
| DELETE | `/workspaces/:workspaceId/members/:userId` | Owner/Admin | → `{ removed: true }` |
| POST | `/workspaces/:workspaceId/leave` | Member+ | → `{ left: true }`; Owner phải chuyển quyền trước |
| POST | `/workspaces/:workspaceId/transfer-ownership` | Owner | `{ userId }` → `{ ownerId }` |
| GET | `/workspaces/:workspaceId/boards` | Member+ | → `{ items: Board[], page, pageSize, total }` |
| POST | `/workspaces/:workspaceId/boards` | Admin+ | `{ name, description? }` → `Board` |
| GET | `/workspaces/:workspaceId/boards/:boardId/lists` | Member+ | → `List[]` |
| POST | `/workspaces/:workspaceId/boards/:boardId/lists` | Admin+ | `{ name, position }` → `List` |
| GET | `/workspaces/:workspaceId/cards?boardId=...` | Member+ | → `{ items: Card[], page, pageSize, total }` |
| POST | `/workspaces/:workspaceId/lists/:listId/cards` | Member+ | `{ title, description?, dueDate? }` → `Card` |
| PATCH | `/workspaces/:workspaceId/cards/:cardId` | Member+ | `{ title?, description?, dueDate?, completedAt? }` → `Card` |
| GET | `/workspaces/:workspaceId/dashboard` | Member+ | → `{ boardCount, cardCount, completedCount, memberCount }` |
| GET | `/plans` | Public | → `{ items: Plan[] }` |
| GET | `/workspaces/:workspaceId/subscription` | Member+ | → `Subscription` |
| POST | `/workspaces/:workspaceId/billing/checkout-session` | Owner | `{ planId }` → `{ checkoutUrl }` |
| POST | `/webhooks/stripe` | Stripe | Raw body + Stripe-Signature → `{ received: true }` |
| GET | `/workspaces/:workspaceId/invoices` | Owner | → `{ items: Invoice[], ... }` |
| POST | `/workspaces/:workspaceId/cards/:cardId/attachments/presign` | Member+ | `{ fileName, contentType, fileSize }` → `{ uploadUrl, storageKey }` |

**Không được dùng trực tiếp `userId` trong request làm căn cứ cấp quyền.** Backend lấy userId từ JWT/session đã xác minh.

### Triển khai TV1

- Email được trim/lowercase trước khi lưu; mật khẩu dùng bcrypt. Verification, reset và refresh token chỉ lưu SHA-256 hash, có hạn dùng và được tiêu thụ/luân phiên một lần.
- `workspace_invitations` lưu hash token; người nhận phải đăng nhập bằng tài khoản đã xác thực có email khớp. Khi chấp nhận, transaction khóa hàng Workspace trước khi kiểm tra `plans.max_members` và thêm thành viên.
- Local dùng adapter email ghi link giả lập vào log NestJS. Không dùng adapter này trên production; tích hợp SES trước khi triển khai thật.
- `DELETE Workspace` yêu cầu xác nhận chính xác slug. Workspace có gói trả phí hoặc hóa đơn được giữ lại và không thể xóa bằng endpoint TV1.
- Các endpoint mutation xác thực quyền phía backend. Access token là bearer JWT ngắn hạn; refresh token được thu hồi khi logout/reset mật khẩu.

## Ví dụ request/response

### Tạo Board

```http
POST /api/v1/workspaces/11111111-1111-4111-8111-111111111111/boards
Authorization: Bearer <accessToken>
Content-Type: application/json

{"name":"Dự án Cloud","description":"Board của Workspace Alpha"}
```

```json
{
  "id": "22222222-2222-4222-8222-222222222222",
  "workspaceId": "11111111-1111-4111-8111-111111111111",
  "name": "Dự án Cloud",
  "description": "Board của Workspace Alpha",
  "isArchived": false,
  "createdAt": "2026-11-29T08:00:00Z"
}
```

### Lỗi truy cập chéo tenant

```http
HTTP/1.1 403 Forbidden
```

```json
{"code":"FORBIDDEN","message":"Bạn không có quyền truy cập Workspace này","details":null}
```

### Billing Checkout

```json
// POST /api/v1/workspaces/:workspaceId/billing/checkout-session
{"planId":"55555555-5555-4555-8555-555555555555"}
```

```json
{"checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_example"}
```

Số tiền không được lấy trực tiếp từ Frontend; Backend chọn giá từ kế hoạch hợp lệ. URL là ví dụ minh họa.

## Definition of Done cho mỗi endpoint

1. DTO request, response và các HTTP status được mô tả ở Swagger/OpenAPI.
2. Xác thực và kiểm tra role/tenant (nếu có); không trả dữ liệu Workspace khác.
3. Có test happy path, 400 validation, 401 thiếu auth, 403 sai quyền, 404 tài nguyên không thuộc tenant.
4. Frontend mock trả cùng shape với Backend.
5. Nếu thay field/route, sửa file này và fixtures trong cùng PR hoặc PR contract đi trước.
