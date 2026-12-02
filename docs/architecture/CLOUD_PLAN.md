# AWS Deployment Plan — Target vs Demo

## Kiến trúc mục tiêu trong sơ đồ draw.io

`Users → Route 53 / CloudFront + WAF → Public ALB → Frontend ASG (2 EC2 React/Nginx, 2 AZ) → Internal ALB → Backend ASG (2 EC2 NestJS, 2 AZ) → RDS PostgreSQL Multi-AZ`. Backend còn có S3 private, ElastiCache, Stripe Test Mode, SES, Secrets Manager, CloudWatch, AWS Backup. VPC với Public Web/App/Data subnets; Security Groups hạn chế luồng; NAT Gateway cho private egress; Nginx forward `/api/*` vào Internal ALB. Đường Stripe Webhook chiều vào: Stripe → CloudFront/Public ALB → Nginx → Internal ALB → NestJS.

## Cấu hình demo tối giản vì credit 100 USD

- Phát triển Local bằng Docker Compose và Stripe Test Mode trước.
- Khi nghiệm thu nghiệp vụ: 1 EC2 có Nginx/React và NestJS qua Docker, 1 RDS PostgreSQL Single-AZ private, S3 private, CloudWatch cơ bản nếu quota/credit cho phép.
- Khi cần chứng minh HA: triển khai 2 ALB, ASG và Multi-AZ **trong thời gian kiểm thử ngắn**, ghi hình kết quả và dọn tài nguyên đắt tiền. Không nhận là đã đạt HA nếu thực tế chỉ chạy 1 EC2.
- Chọn Region được tài khoản sinh viên cấp quyền; sơ đồ gốc Singapore, ảnh Console gần đây us-east-1, **phải thống nhất Region khi triển khai**.
- Kiểm tra IAM, quota, credit, RDS backup retention; dùng riêng secrets qua AWS, không commit `.env`.

## Đầu ra nhóm cần có

- IaC template hoặc tài liệu tạo subnet/SG/ALB/ASG/RDS theo thứ tự.
- Dockerfile Frontend / Backend, Nginx config, CI/CD workflow.
- Checklist deploy/rollback, health check, cảnh báo CloudWatch và thử backup/restore.
- Chi phí dự kiến + hóa đơn/screenshot AWS thật (che Account ID).
