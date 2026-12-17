# S3 private — TV2

Dùng bucket theo môi trường, bật Block Public Access, Bucket owner enforced và mã hóa mặc định. Bucket policy từ chối request qua HTTP. IAM role backend được cấp GetObject, PutObject và DeleteObject trên prefix attachment cần sử dụng. Browser gửi/nhận nội dung qua URL ký ngắn hạn và dùng danh sách origin CORS của frontend cho các phương thức cần thiết.

Backend tạo storage key dạng `workspaces/<workspaceId>/cards/<cardId>/<uuid>`. Khi cấp URL upload, kiểm tra tenant, loại tệp, kích thước và quota. Dùng upload với ràng buộc kích thước, xác nhận đối tượng và metadata trước khi công bố Attachment. Kiểm tra lại membership khi cấp URL download. Quyền xóa dành cho người tải hoặc Admin/Owner theo contract cần chốt. Với retry, xác nhận theo cùng upload ID. Thu hồi tệp upload bị bỏ dở bằng lifecycle trên prefix staging và tác vụ dọn metadata tương ứng.

Đề xuất dùng versioning nếu demo cần khôi phục tệp đã thay đổi. Giới hạn thời gian giữ phiên bản cũ bằng lifecycle và xác minh cách quota tính các phiên bản. Khi phục hồi DB, kiểm tra các storage key được phục hồi vẫn có đối tượng tương ứng. S3 thật sẽ được thử sau khi có môi trường AWS.
