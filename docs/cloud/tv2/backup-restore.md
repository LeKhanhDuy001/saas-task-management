# Quy trình Backup & Restore — TV2

## 1. Diễn tập sao lưu và khôi phục trên PostgreSQL local

Diễn tập được thực hiện bằng `pg_dump` (custom format `-Fc`) từ database `saas_task` sang database độc lập `saas_task_restore_test` trên Docker Compose PostgreSQL 17:

```powershell
docker compose exec -T postgres pg_dump -U taskapp -d saas_task -Fc -f /tmp/saas_task_backup.dump
docker compose exec -T postgres psql -U taskapp -d saas_task `
  -c "DROP DATABASE IF EXISTS saas_task_restore_test;" `
  -c "CREATE DATABASE saas_task_restore_test OWNER taskapp;"
docker compose exec -T postgres pg_restore -U taskapp -d saas_task_restore_test /tmp/saas_task_backup.dump
```

### Kết quả đối chiếu sau khôi phục

- **Thời gian khôi phục (`pg_restore`):** `1853 ms` (~1.85 giây) trên schema trống với 22 bảng ứng dụng.
- **Mốc dữ liệu:** bản sao lưu đồng bộ tại thời điểm chạy `pg_dump`, giữ nguyên toàn bộ 22 bảng ứng dụng (`_prisma_migrations` và các bảng `boards`, `lists`, `cards`, `attachments`, v.v.) cùng khóa ngoại và index.
- **Kiểm tra sau phục hồi:**
  - `SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';` → `22`.
  - Truy vấn đối chiếu `boards`, `lists`, `cards`, `attachments` trên DB khôi phục hoạt động bình thường trước khi dọn `saas_task_restore_test`.
- Khi diễn tập với dữ liệu có `attachments`, đối chiếu thêm `storage_key` (`workspaces/<workspaceId>/cards/<cardId>/<uuid>`) trong bảng `attachments` với đối tượng tương ứng trên S3/local storage.

## 2. Chính sách RDS Snapshot & Retention (AWS)

Theo [infra/aws/data/README.md](../../../infra/aws/data/README.md):
- **Demo (Single-AZ):** bật automated backups với retention **7 ngày**; tạo manual snapshot trước khi chạy migration thay đổi schema.
- **Mục tiêu (Multi-AZ):** áp dụng automated backups + Point-in-Time Recovery (PITR) và diễn tập restore sang instance DB mới trong cùng private data subnet group trước khi cắt đổi endpoint.

## 3. Chính sách S3 Lifecycle & Versioning (AWS)

Theo [infra/aws/storage/README.md](../../../infra/aws/storage/README.md):
- **Staging / upload dang dở:** cấu hình S3 Lifecycle rule tự động xóa object chưa được xác nhận metadata hoặc multipart upload dang dở sau thời hạn ngắn (ví dụ 1–7 ngày) trên prefix tạm, kết hợp dọn metadata tương ứng.
- **Versioning:** bật S3 Versioning nếu cần khôi phục tệp bị ghi đè/xóa nhầm; dùng Lifecycle rule hết hạn phiên bản cũ (noncurrent version expiration) để kiểm soát dung lượng và chi phí.
