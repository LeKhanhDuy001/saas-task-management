# Tạo 19 bảng SaaS Task Management bằng Prisma 7.10.1 + Neon development

## Nội dung gói

- `src/backend/prisma/schema.prisma`: 19 model; **132 cột** giữ tên từ `class_diagram(2).drawio` bằng `@map`, `@@map`.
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

## 1. Sao chép file vào project Ubuntu (WSL2)

Nếu đã tải file `schema_saas_task_management.prisma` vào Windows Downloads, trong terminal **Ubuntu**:

```bash
cd ~/projects/saas-task-management-starter/src/backend
cp prisma/schema.prisma prisma/schema.prisma.bak
cp "/mnt/c/Users/PC/Downloads/schema_saas_task_management.prisma" prisma/schema.prisma
```

Hoặc giải nén gói zip từ Windows Downloads vào **project root**:

```bash
cd ~/projects/saas-task-management-starter
cp src/backend/prisma/schema.prisma src/backend/prisma/schema.prisma.bak
unzip -o "/mnt/c/Users/PC/Downloads/saas_task_management_prisma_19_tables.zip" -d .
```

Chỉ chọn **một** trong hai cách. Thay đường dẫn Downloads nếu Windows user khác `PC`.

## 2. Kiểm tra schema và backend — KHÔNG đụng Neon

```bash
cd ~/projects/saas-task-management-starter/src/backend
npx prisma format
npx prisma validate
npx prisma generate
npm run build
```

Nếu `validate` báo lỗi, **chưa chạy migration**, gửi lỗi để sửa.

## 3. Kiểm tra đúng branch và không có bảng sẵn

Trước khi tạo migration, so sánh hostname `DIRECT_URL` với Neon Console → branch **development** → Connect (pooling **OFF**). Mỗi thành viên chỉ xem hostname, không chia sẻ password/URL đầy đủ.

```bash
node --input-type=module -e '
import "dotenv/config";
const u = new URL(process.env.DIRECT_URL);
console.log("DIRECT HOST:", u.hostname);
console.log("DATABASE:", u.pathname.slice(1));
if (u.hostname !== "ep-nameless-bonus-bimb37cf.c-5.ap-southeast-1.aws.neon.tech") {
  console.error("STOP: DIRECT_URL khong khop host development da xac nhan!");
  process.exit(1);
}
'
```

Nếu hostname Development đã đổi trên Neon, kiểm tra thủ công lại và cập nhật guard tương ứng. **Không chạy tiếp nếu host không khớp**.

Kiểm tra bảng hiện có (chỉ đọc):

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
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  console.log('Bang dang co:', result.rows.map(r => r.table_name));
  if (result.rows.length > 0) {
    console.error('STOP: Database da co bang, khong tao migration from-empty!');
    process.exitCode = 1;
  }
} finally { await client.end().catch(() => {}); }
NODE
```

Nếu có bảng, dừng và kiểm tra trạng thái migrations/drift trước khi dùng các lệnh bên dưới. Nếu có nhiều người cùng làm, **chỉ một người quản lý migration**.

## 4. Tạo file migration SQL để review — KHÔNG đụng Neon

Chỉ dùng các lệnh dưới đây với một project chưa có migration. Xem trước bằng `ls -la prisma/migrations` nếu tồn tại.

```bash
cd ~/projects/saas-task-management-starter/src/backend
mkdir -p prisma/migrations/20261201_init
printf 'provider = "postgresql"\n' > prisma/migrations/migration_lock.toml
npx prisma migrate diff \
  --from-empty \
  --to-schema prisma/schema.prisma \
  --script > prisma/migrations/20261201_init/migration.sql

# Phải in ra 19 (nếu CLI thành công)
grep -c '^CREATE TABLE' prisma/migrations/20261201_init/migration.sql

# Xem SQL trước khi áp dụng
less prisma/migrations/20261201_init/migration.sql
```

Nếu số lượng không phải 19 hoặc có `DROP TABLE`, dừng lại để kiểm tra. Lệnh `migrate diff` trên không kết nối database vì diff từ empty đến schema file.

## 5. Áp dụng migration (THAO TÁC TẠO BẢNG THẬT trên Neon Development)

Chỉ **một người** chạy sau khi đã kiểm tra SQL, DB trống và host chính xác:

```bash
npx prisma migrate deploy
npx prisma generate
```

`deploy` sử dụng `DIRECT_URL` qua `prisma7.config.ts`; có thay đổi thật trên branch Neon đang trỏ tới. **Không chạy trên production**.

## 6. Xác nhận bảng đã tạo (chỉ đọc)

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

Dự kiến **19 bảng nghiệp vụ + `_prisma_migrations` = 20 bảng** trên schema public khi migration ban đầu thành công.

**Không chạy** `prisma migrate reset`, `prisma db push` hoặc `npm audit fix --force` để tạo bảng.
