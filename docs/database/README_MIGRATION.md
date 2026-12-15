# Tạo schema SaaS Task Management bằng Prisma 7.10.1

## Nội dung gói

- `src/backend/prisma/schema.prisma`: 19 model lõi; **132 cột** giữ tên từ `class_diagram(2).drawio` bằng `@map`, `@@map`, cộng 3 bảng hỗ trợ Auth/Workspace của TV1.
- `docs/database/class-diagram.drawio`: bản thiết kế gốc.
- `docs/database/README_MIGRATION.md`: tài liệu này.

## Quyết định thiết kế được bổ sung

- `id` UUID có `gen_random_uuid()` mặc định (PostgreSQL); bảng nối `card_members`, `card_labels` dùng khóa chính ghép.
- `email`, `slug`, tên role, `provider_event_id` là duy nhất; UNIQUE cho (`workspace_id`,`user_id`) và một số ID Stripe có giá trị không null.
- Các cột thời gian dùng `TIMESTAMPTZ(6)` để chuẩn hóa các tên `TIMESTAMP`, `TIMESTAMPTZ`, `TIMESTAMPZ` chưa thống nhất trong Draw.io.
- Tự động tạo `created_at`, `is_archived`, `is_checked`, `is_verified`; `updated_at` do Prisma Client cập nhật khi cập nhật dữ liệu qua Prisma.
- `position` dùng DECIMAL(18,6); giá hóa đơn/giá gói là DECIMAL(12,2); `features`/`payload` là JSONB.
- Khóa ngoại với hành vi xóa: dữ liệu con của boards/lists/cards chủ yếu cascade; dữ liệu liên quan người tạo, invoice, payment, subscription được restrict để bảo vệ lịch sử.
- `subscriptions` **không** unique trên workspace, vì workspace có thể có lịch sử nhiều subscription. Quy tắc tối đa một subscription hiệu lực tại một thời điểm phải được xử lý tại service hoặc thêm partial unique index bằng migration thủ công sau.
- Ràng buộc *cùng một tenant* giữa card, label, người được gán, và người bình luận không thể dựa vào FK đơn giản của sơ đồ này; NestJS phải kiểm tra membership/workspace trước mỗi hành động.

**Các độ dài VARCHAR, nullable, defaults và UNIQUE bổ sung là đề xuất thiết kế. Cần review với nhóm trước khi áp dụng DB đang có dữ liệu.**

## TV1 — bảng Auth và lời mời Workspace

Migration `20261207110000_tv1_auth_workspace` bổ sung `auth_tokens`, `refresh_tokens`, và `workspace_invitations`. Các token chỉ lưu dưới dạng hash; migration không thay đổi hay xóa 19 bảng lõi. Chạy migration trên PostgreSQL local trước. Không áp dụng lên Neon/shared DB nếu chưa được migration owner của nhóm review và phê duyệt.

Để chạy local, bật PostgreSQL bằng `docker compose up -d postgres`, rồi dùng các `DATABASE_URL`/`DIRECT_URL` local trong [backend README](../../src/backend/README.md). Seed chỉ cho phép database local `saas_task` hoặc Neon development đã được allowlist; production/host khác sẽ bị từ chối.

## 1. Kiểm tra schema — không kết nối database

```bash
cd ~/projects/saas-task-management-starter/src/backend
npx prisma validate
npx prisma generate
npm run build
```

Nếu `validate` báo lỗi, chưa chạy migration. Migrations đã có trong repository; không tạo lại migration khởi tạo từ `--from-empty`.

## 2. Migration đã có trong repository

```bash
ls -la prisma/migrations
```

`20261201_init` tạo 19 bảng lõi. `20261207110000_tv1_auth_workspace` chỉ tạo thêm ba bảng Auth/Invitation của TV1. Review SQL trước khi áp dụng.

## 3. Áp dụng migration (chỉ database local khi phát triển)

Chạy trên local PostgreSQL sau khi review SQL. Không trỏ các lệnh này tới Neon hay production nếu chưa có phê duyệt rõ ràng từ người quản lý migration:

```bash
DATABASE_URL='postgresql://taskapp:taskapp_local_only@localhost:5432/saas_task' \
DIRECT_URL='postgresql://taskapp:taskapp_local_only@localhost:5432/saas_task' \
npx prisma migrate deploy
npx prisma generate
```

`deploy` dùng `DIRECT_URL` trong process; các lệnh ví dụ ở đây chỉ trỏ đến PostgreSQL local của Docker Compose. Không sử dụng một `.env` hiện có nếu chưa xác nhận nó trỏ tới local.

## 4. Xác nhận bảng đã tạo (chỉ đọc)

```bash
node --input-type=module <<'NODE'
import 'dotenv/config';
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DIRECT_URL });
try {
  await client.connect();
  const result = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema='public' AND table_type='BASE TABLE'
    ORDER BY table_name
  `);
  console.table(result.rows);
  console.log('So bang:', result.rows.length);
} finally { await client.end().catch(() => {}); }
NODE
```

Dự kiến **22 bảng nghiệp vụ + `_prisma_migrations` = 23 bảng** khi cả migration lõi và migration TV1 đều áp dụng trên database local.

**Không chạy** `prisma migrate reset`, `prisma db push` hoặc `npm audit fix --force` để tạo bảng.
