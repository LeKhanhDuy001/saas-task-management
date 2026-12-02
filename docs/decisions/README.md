# Quyết định thiết kế / thay đổi hợp đồng

Mọi đề xuất sửa endpoint, DTO, database, quota hoặc vai trò phải tạo PR cập nhật `docs/contracts/API_CONTRACT_V1.md` và/hoặc file thiết kế này.

Mẫu ADR ngắn:

```md
# ADR-001: <Tên quyết định>
- Ngày / tác giả:
- Vấn đề:
- Phương án chọn:
- Phương án không chọn:
- Ảnh hưởng Frontend / Backend / Billing / Database / AWS:
- Kế hoạch chuyển đổi không phá vỡ contract:
```

**Prisma schema/migrations** là khu vực chỉnh sửa phối hợp. Thành viên 2 chịu trách nhiệm áp dụng migration; thành viên 3 mô tả các trường billing cần bổ sung ở ADR trước khi tích hợp.
