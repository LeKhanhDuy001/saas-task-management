# Kiến trúc SaaS Task Management — Thành viên 2

## Phạm vi và cấu trúc

TV2 chịu trách nhiệm Kanban (Board, List, Card), người được gán, checklist, label, bình luận, tệp đính kèm, dữ liệu PostgreSQL/RDS, S3 private và sao lưu. Auth, Workspace và Membership do TV1 phụ trách. Billing, Stripe và Dashboard do TV3 phụ trách, kể cả Dashboard xuất hiện trên sơ đồ UC2.

| Tầng | Đường dẫn trong repo | Trách nhiệm |
| --- | --- | --- |
| React, Vite, TypeScript | `src/frontend/src/features/{boards,lists,cards,attachments}/` | Kanban theo Workspace và chi tiết Card |
| NestJS, TypeScript | `src/backend/src/modules/{boards,lists,cards,card-members,checklists,labels,comments,attachments}/` | REST, kiểm tra quyền, thao tác Task |
| Prisma 7, PostgreSQL | `src/backend/prisma/` | Schema dùng chung 19 model, migration và seed |
| AWS | `infra/aws/data/`, `infra/aws/storage/`, `docs/cloud/tv2/` | RDS, S3 và quy trình backup/restore |

Đã có giao diện mock trong features/boards, features/cards và features/attachments, cùng các API NestJS cho Board/List/Card và Comment. API đọc danh tính từ request.user do tầng Auth cung cấp và kiểm tra membership bằng Prisma. Tailwind và shadcn/ui xuất hiện trên sơ đồ AWS, frontend hiện có React và Vite.

## Dữ liệu và luồng xử lý

- React gọi NestJS qua `/api/v1/workspaces/:workspaceId/...` theo [API Contract v1](docs/contracts/API_CONTRACT_V1.md). API dùng UUID. Theo contract, Member đọc Board/List và tạo/sửa Card, Admin trở lên tạo Board/List.
- NestJS lấy người dùng từ danh tính đã xác thực và kiểm tra membership, role trước mỗi thao tác. Truy vấn tài nguyên con luôn đi theo chuỗi Workspace → Board → List → Card. Kiểm tra đích khi di chuyển Card, gán người, gắn Label và truy cập Attachment. Trả 403 khi thiếu quyền Workspace và 404 khi tài nguyên nằm ngoài Workspace hợp lệ.
- Tách phụ thuộc bằng `CurrentUserPort`, `WorkspaceAccessPort`, `EntitlementPort` và `FileStoragePort`. Dùng fixture hai Workspace để phát triển và kiểm thử. Triển khai AWS dùng adapter xác thực, kiểm tra quota và lưu trữ thật.
- Prisma truy cập PostgreSQL. Schema đã có index Board theo Workspace, List theo Board, Card theo List. Migration dùng chung do một người được phân công áp dụng.
- Với tệp đính kèm, backend kiểm tra quyền, loại, kích thước và quota trước khi cấp URL có hạn dùng cho key do server sinh. Kiểm tra đối tượng đã tải trước khi xác nhận metadata. Khi tải xuống, kiểm tra lại quyền trên Card trước khi cấp URL đọc. Các bước ngoài contract draft cần được thống nhất.

## Môi trường

- Local dùng PostgreSQL 17 trong Docker Compose. Compose cũng có Redis cho nhu cầu dùng chung. NestJS lấy `DATABASE_URL`. Prisma CLI đọc `DIRECT_URL` qua `prisma7.config.ts`.
- Nhóm dùng Neon project `saas-task-management`, branch `development`, database `neondb` và SSL. Backend có thể dùng pooled URL. pgAdmin và migration dùng direct host. URL và mật khẩu lưu ở cấu hình riêng của môi trường.
- Mục tiêu AWS theo [Cloud Plan](docs/architecture/CLOUD_PLAN.md) là CloudFront/WAF → Public ALB → React/Nginx → Internal ALB → NestJS → RDS PostgreSQL Multi-AZ. DB nằm trong các subnet dữ liệu private, cổng 5432 nhận từ security group backend. NestJS dùng IAM role quyền tối thiểu với S3 private. Thiết kế sao lưu gồm retention, khôi phục sang DB riêng và kiểm tra dữ liệu sau khôi phục.
- Demo theo Cloud Plan có thể dùng một EC2 và RDS private Single-AZ. Multi-AZ và quy trình khôi phục cần được kiểm chứng khi có môi trường AWS.

Theo dõi tiến độ trong [task.md](task.md).
