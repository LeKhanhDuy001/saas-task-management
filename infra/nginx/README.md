# Nginx Frontend reverse proxy (sẽ tạo config khi Docker hóa)

Nginx trên EC2 Frontend phục vụ static build React và reverse proxy đường `/api/` qua **Internal ALB** tới NestJS Backend. Trình duyệt không kết nối thẳng Internal ALB. Thêm cấu hình TLS/trusted proxy theo VPC thực tế khi deploy.

Local có thể dùng proxy của Vite hoặc gọi trực tiếp NestJS nếu CORS được cấu hình an toàn.
