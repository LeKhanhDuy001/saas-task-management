# RDS PostgreSQL — TV2

Đầu vào từ TV1 gồm VPC, hai subnet dữ liệu ở hai AZ và security group của backend. Tạo DB subnet group từ hai subnet này. RDS dùng private endpoint, tắt public access, bật mã hóa và chỉ nhận TCP 5432 từ backend security group. Luồng admin và migration dùng một tiến trình có quyền chạy trong VPC. Tách role ứng dụng khỏi role migration và lưu thông tin kết nối trong Secrets Manager. Ép kết nối TLS và xác minh CA của RDS.

Demo dự kiến dùng Single-AZ. Kiến trúc mục tiêu dùng Multi-AZ và cần thử failover riêng. Chính sách backup đề xuất giữ bản sao tự động 7 ngày cho demo và tạo snapshot trước thay đổi schema. Nhóm chốt thời gian giữ bản sao và mục tiêu RPO/RTO trước khi triển khai.

Để diễn tập restore, chọn snapshot hoặc mốc khôi phục, tạo DB riêng trong subnet group tương ứng, cấp quyền truy cập cho tiến trình kiểm tra và giữ nguyên endpoint đang phục vụ. Kiểm tra số bảng, bản ghi Board/List/Card mẫu và khả năng cách ly Workspace. Ghi mốc dữ liệu khôi phục được và thời gian từ lúc bắt đầu đến lúc API qua smoke test. Chỉ đổi endpoint nếu đã quyết định chuyển sang DB đã khôi phục.

## Application configuration

See [production Compose deployment](../compose/README.md). Configure the official CA bundle for both runtime and migration, use the real RDS DNS endpoint, and remove SSL parameters from the connection URLs when `TASK_DB_TLS_REQUIRED=true`. The runtime adapter verifies the certificate against the CA and the migration image uses Prisma's strict SSL acceptance. The local application and local migration tests may explicitly disable TLS only for their isolated local PostgreSQL servers.
