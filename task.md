# Tiến độ thành viên 2

Cập nhật 03/12/2026 · Nhánh `feature/task-management` · **Chưa hoàn thành TV2.**

## Đối chiếu phân công

| Mục | Trạng thái hiện tại |
| --- | --- |
| TV2-FE01 | Mock có chọn Workspace, tạo/đổi tên/lưu trữ Board, tạo/đổi tên/sắp xếp List. Còn khôi phục Board và lưu trữ List theo UC2. |
| TV2-FE02 | Mock có tạo/sửa/xóa/chuyển Card giữa List, mô tả, hạn và hoàn thành. Còn sắp xếp Card trong cùng List và lưu trữ Card trên UI. |
| TV2-FE03 | Mock có checklist, bình luận và chọn/tải xuống/gỡ tệp trong trình duyệt. Còn label, gán người và upload/download qua API. |
| TV2-FE04 | Mock phân dữ liệu theo Workspace. Còn API client và tích hợp giao diện với NestJS. |
| TV2-BE01 | NestJS/Prisma đã có Board/List/Card, position, archive, hạn chót, hoàn thành và chuyển Card. Các route mở rộng cần review contract. |
| TV2-BE02 | API thêm/sửa/xóa bình luận và đọc cùng chi tiết Card. Còn checklist, assignee và label. |
| TV2-BE03 | Còn presign upload/download, xác nhận metadata, validation và adapter lưu trữ. |
| TV2-BE04 | Dùng các model và index Task trong schema 19 bảng hiện tại. Migration init chạy thành công trên PostgreSQL local. |
| TV2-BE05 | API kiểm tra membership/role và scope truy vấn theo tenant. E2E local dùng danh tính fixture trong test, gồm happy path, 400/401/403/404. Còn nối guard thật của TV1 và bổ sung Swagger/định dạng lỗi theo contract. |
| TV2-BE06 | Còn quota Board và storage qua EntitlementPort. |
| TV2-CL01 | Docker Compose PostgreSQL healthy, Prisma generate và migrate deploy thành công, xác nhận 19 bảng. E2E tạo fixture local rồi dọn dữ liệu thử. Seed dùng chung chỉ cho phép Neon development. |
| TV2-CL02 | Có [thiết kế RDS](infra/aws/data/README.md). |
| TV2-CL03 | Có [thiết kế S3](infra/aws/storage/README.md). Còn kiểm thử adapter local. |
| TV2-CL04 | Có quy trình RDS restore. Đã thử `pg_dump` và `pg_restore` vào DB local riêng, thấy 20 bảng public gồm bảng migration. |
| TV2-CL05 | Đã demo migration và fixture bằng kiểm thử local. Còn demo attachment cách ly Workspace. |

## Kiểm thử và tích hợp

- Frontend build và lint đã qua với Kanban mock. Thay đổi mock chỉ có trong phiên hiện tại.
- Backend nhận danh tính từ `request.user`. Repo hiện chưa có guard của TV1 để gắn người dùng đã xác thực khi chạy app bình thường.
- PostgreSQL local dùng Compose. Xem [cách chạy và test](docs/cloud/tv2/local-postgres.md).
- Neon development đã được kiểm tra chỉ đọc và có 19 bảng ứng dụng. Migration và dữ liệu fixture ở lượt này chỉ chạy local.
- AWS ở mức tài liệu thiết kế theo yêu cầu.
