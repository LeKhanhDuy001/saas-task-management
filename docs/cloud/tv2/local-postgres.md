# PostgreSQL local cho TV2

Từ thư mục gốc repo, khởi động riêng PostgreSQL trong Compose.

```powershell
docker compose config --quiet
docker compose up -d --wait postgres
docker compose exec postgres pg_isready -U taskapp -d saas_task
```

Từ `src/backend`, đặt hai biến trong phiên PowerShell để Prisma và NestJS cùng dùng DB local của Compose. Các giá trị bên dưới lấy từ cấu hình Compose local.

```powershell
Set-Location src/backend
$env:DATABASE_URL = 'postgresql://taskapp:taskapp_local_only@127.0.0.1:5432/saas_task'
$env:DIRECT_URL = $env:DATABASE_URL
npm ci
npx prisma validate --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
npm run build
npm test
$env:TV2_TEST_LOCAL = '1'
npm run test:e2e
Remove-Item Env:TV2_TEST_LOCAL
```

Từ thư mục gốc, đếm bảng ứng dụng bằng truy vấn chỉ đọc.

```powershell
docker compose exec postgres psql -U taskapp -d saas_task -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';"
docker compose stop postgres
```

Schema ban đầu có 19 bảng ứng dụng; sau khi áp dụng thêm migration `20261207110000_tv1_auth_workspace` sẽ có 22 bảng ứng dụng (và `_prisma_migrations` là 23). Bằng chứng chạy local gồm trạng thái healthy, số bảng và kết quả test. Neon `development` dùng credential của nhóm và có quy trình migration riêng do người phụ trách thực hiện.

Seed hiện tại chỉ cho phép Neon development. Bài e2e TV2 tự tạo hai Workspace và dữ liệu fixture trên DB local, rồi dọn dữ liệu thử sau khi chạy.
