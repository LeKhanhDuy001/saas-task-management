# Kế hoạch thành viên 2 — Quản lý công việc

**Chờ duyệt · 15/12/2026.** Mục tiêu bàn giao là người dùng đăng nhập, chọn
Workspace, mở bảng công việc theo mẫu Todo List, thao tác trên thẻ và tải lại
trang vẫn thấy dữ liệu đã lưu. Thành viên ở Workspace khác chỉ thấy dữ liệu
thuộc phạm vi được cấp quyền.

## Điểm xuất phát

| Nguồn đã đối chiếu | Phần kế thừa |
| --- | --- |
| `main` tại `565a39d` | TV1 đã có đăng nhập, Workspace đang chọn, danh sách thành viên, API client, JWT guard, guard membership/role, validation và bộ lọc lỗi. Prisma có migration init và migration Auth/Workspace của TV1. |
| `feature/task-management` tại `c1d7406` | TV2 đã có giao diện Bảng/Danh sách, kéo thả và sắp xếp trong cột, lọc, lưu trữ/khôi phục Board. Card, checklist, bình luận, người phụ trách và tệp trên giao diện đang dùng dữ liệu trong phiên. Backend đã có controller Board/List/Card/Comment, kiểm tra membership và bài E2E local. |
| Tài liệu TV2 trên nhánh tính năng | Đã có hướng dẫn PostgreSQL local, thiết kế RDS/S3 và quy trình backup/restore. Kết quả cũ mô tả schema ban đầu. Khi tích hợp cần kiểm tra lại với cả hai migration hiện có trên `main`. |

Triển khai tiếp trên `feature/task-management`. Tích hợp phần TV1 từ `main`
vào nhánh này, đặc biệt tại `App.tsx`, `AppModule` và CSS dùng chung.
Luồng vào màn hình là đăng nhập → chọn Workspace → Công việc.
Frontend dùng React/Vite/TypeScript trong `src/frontend/src/features/`;
backend dùng NestJS/Prisma/PostgreSQL trong cấu trúc `src/backend/` hiện có.

## Đợt 1 — Nối bảng công việc với Workspace và dữ liệu thật

- [x] **TV2-BE04** Đối chiếu model, khóa ngoại và index của Board/List/Card
  và các bảng cộng tác với ERD, schema và lịch sử migration hiện có.
  Nếu phát hiện thiếu ràng buộc, ghi đề xuất theo quy trình schema của nhóm.
- [x] **TV2-BE05** Nối module Task với JWT, membership và role guard của TV1.
  Lấy người dùng từ JWT đã xác minh. Mỗi truy vấn tài nguyên con phải kiểm tra
  chuỗi Workspace → Board → List → Card, kể cả List đích khi chuyển thẻ.
  Nghiệm thu bằng hai Workspace và các trường hợp 400, 401, 403, 404.
- [x] **TV2-BE01** Hoàn thiện thao tác Board/List/Card theo UC2. Kiểm tra
  lưu trữ/khôi phục Board, nền Board, đổi tên/sắp xếp/lưu trữ List, chi tiết,
  di chuyển, sắp xếp, lưu trữ/xóa Card, hạn chót và `completedAt`. Backend
  thực thi chế độ chỉ xem của Board đã lưu trữ. Kéo thẻ rồi tải lại phải giữ
  đúng cột và thứ tự.
- [x] **TV2-FE04** Dùng `src/frontend/src/lib/api-client.ts`, Workspace đang
  chọn và danh sách thành viên từ TV1. Thay dữ liệu mẫu bằng API qua adapter
  của feature Task. Mock dùng cùng DTO để phát triển và kiểm thử. Kiểm tra
  chuyển nhanh giữa hai Workspace, trạng thái tải/lỗi/rỗng và hoàn tác phần
  hiển thị khi thao tác lưu thất bại.
- [x] **TV2-FE01** Giữ bố cục Todo List đã gửi gồm thanh điều hướng trái,
  bộ lọc phía trên, nút Bảng/Danh sách và Tạo công việc. Dùng lại các component
  trong `features/boards/`. Bốn cột mẫu là Cần làm, Đang làm, Chờ duyệt,
  Hoàn thành. Hiển thị các List thực tế của Board theo thứ tự đã lưu.
  Kiểm tra vai trò quản lý Board/List và thông báo dự án lưu trữ.
- [x] **TV2-FE02** Nối hộp thoại chi tiết, tạo/sửa/xóa, hoàn thành và kéo thả
  Card với API. Kiểm tra cả hai chế độ xem, tìm theo tiêu đề/mô tả, lọc trạng
  thái/người phụ trách/quá hạn và thao tác trên màn hình nhỏ. Duy trì JSX
  xuống dòng theo component như giao diện đã làm.

**Mốc duyệt kết quả:** đăng nhập bằng tài khoản TV1, tạo Board/List/Card,
chuyển một thẻ và sắp xếp lại một thẻ trong cùng List. Tải lại trang để xác
nhận kết quả. Chuyển sang Workspace B và kiểm tra danh sách lẫn API chi tiết.

## Đợt 2 — Cộng tác, tệp và hạn mức

- [x] **TV2-BE02** Giữ API Comment hiện có, bổ sung checklist và checklist item,
  gán/gỡ thành viên, tạo và gắn/gỡ nhãn. Kiểm tra người được gán là thành viên
  của Workspace, nhãn thuộc đúng phạm vi và người dùng chỉ sửa/xóa bình luận
  của mình. Mô tả DTO, quyền và HTTP status trong OpenAPI.
- [x] **TV2-BE06** Phối hợp TV3 mở rộng `EntitlementPort` hiện có trên
  `main` (hiện cung cấp `getMemberLimit`) cho hạn mức Board và dung lượng.
  Tích hợp kiểm tra tại backend khi tạo Board và nhận upload. Kiểm thử sát
  ngưỡng, vượt ngưỡng và hai yêu cầu đồng thời. Dùng adapter giả theo cùng
  hợp đồng trong lúc chờ tích hợp Billing.
- [x] **TV2-BE03** Theo route presign trong API Contract v1, kiểm tra quyền,
  MIME, kích thước và quota trước khi cấp URL. Server tạo storage key theo
  Workspace/Card. Xác nhận đối tượng trước khi lưu metadata Attachment.
  Kiểm tra lại quyền khi tải xuống/gỡ tệp; xử lý retry và upload dang dở.
- [x] **TV2-FE03** Nối `features/cards/` và `features/attachments/` với các
  API trên. Hiển thị checklist, nhãn, thành viên, bình luận và tệp trong
  chi tiết Card. Thử upload/download, lỗi quá dung lượng và mở lại thẻ sau
  khi tải trang. Board lưu trữ cho phép xem và tải tệp đã được cấp quyền.

**Mốc duyệt kết quả:** gán thành viên, thêm nhãn, đánh dấu checklist, sửa
bình luận và tải lại một tệp qua giao diện. Dùng tài khoản Workspace B để
kiểm tra API từ chối truy cập thẻ và cấp URL tải tệp của Workspace A.

## Đợt 3 — PostgreSQL, S3, sao lưu và bàn giao

- [x] **TV2-CL01** Cập nhật hướng dẫn tại `docs/cloud/tv2/`. Chạy PostgreSQL
  bằng Docker Compose, áp dụng các migration đã commit và seed theo hướng dẫn
  hiện tại trên DB local. Chạy E2E với fixture hai Workspace. DB chung của
  nhóm là Neon `development/neondb`; runtime dùng `DATABASE_URL`, Prisma CLI
  dùng `DIRECT_URL`. Ghi nhận kết quả local và Neon riêng.
- [x] **TV2-CL02** Rà soát `infra/aws/data/` với thiết kế mạng TV1. RDS nằm
  trong hai private data subnet, cổng 5432 nhận từ security group backend,
  secret ở Secrets Manager. Demo dùng cấu hình Single-AZ theo Cloud Plan;
  kiến trúc mục tiêu dùng Multi-AZ.
- [x] **TV2-CL03** Hoàn thiện `infra/aws/storage/` và `FileStoragePort`.
  Dùng adapter local/mock cho bản demo. Đối với S3 private, xác định quyền
  IAM theo prefix, mã hóa, CORS cho frontend và thời hạn presigned URL.
- [x] **TV2-CL04** Diễn tập backup/restore sang DB local riêng, đối chiếu
  Board/List/Card và liên kết Attachment sau phục hồi. Ghi thời gian khôi
  phục, mốc dữ liệu, chính sách snapshot/retention của RDS và lifecycle hoặc
  versioning của S3 theo nhu cầu đã duyệt.
- [ ] **TV2-CL05** Bàn giao hướng dẫn chạy, kết quả migration/seed, build/lint,
  unit/E2E, ảnh demo Todo List và minh chứng upload/download cách ly Workspace.
  Việc tạo tài nguyên AWS thật theo quyết định ngân sách và môi trường của nhóm.

## Các quyết định cần duyệt

1. **Quyền và route ngoài draft v1.** Contract đã quy định Member+ đọc Board/List
   và tạo/sửa Card, Admin+ tạo Board/List. Chốt quyền lưu trữ, khôi phục, xóa,
   quản lý nhãn, gỡ tệp và các route mở rộng trước khi nối UI. Mọi thay đổi
   contract đi cùng PR cập nhật DTO, OpenAPI và fixture.
2. **Hoàn thành và người phụ trách.** Đề xuất dùng `completedAt` làm dữ liệu
   hoàn thành và thống nhất cách ánh xạ cột Hoàn thành khi List được đổi tên.
   Giao diện mock đang chọn một người; ERD có bảng nối `card_members`.
   Đề xuất hỗ trợ nhiều người và lọc thẻ theo từng thành viên được gán.
3. **Quota và vòng đời tệp.** Chốt với TV3 cách tính Board lưu trữ, dung lượng
   upload đang chờ và thời điểm trả quota. Chốt với nhóm hợp đồng xác nhận
   upload, tải xuống và xóa tệp qua `FileStoragePort`.

## Tài liệu đối chiếu

- [Phân công nhóm và mã nhiệm vụ TV2](../saas-task-docs/PHAN_CONG_3_THANH_VIEN.md) · [Sơ đồ UC2](../saas-task-docs/UC2_taskManagement.drawio)
- [API Contract v1](docs/contracts/API_CONTRACT_V1.md) · [OpenAPI TV1](docs/contracts/tv1-openapi.yaml) · [Fixture](docs/contracts/mock-data.json)
- [ERD](docs/database/class-diagram.drawio) · [Quy trình migration](docs/database/README_MIGRATION.md) · [Quyết định thiết kế](docs/decisions/README.md)
- [Hướng dẫn Neon](../saas-task-docs/HUONG_DAN_2_THANH_VIEN_KET_NOI_DATABASE_CHUNG_NEON.md) · [Cloud Plan](docs/architecture/CLOUD_PLAN.md) · [Thiết kế mạng TV1](docs/cloud/tv1/README.md)
