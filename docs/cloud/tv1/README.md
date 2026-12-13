# TV1 — Network and Frontend delivery

This is a deployment design, not provisioned AWS infrastructure. Do not run `terraform apply` or claim AWS availability until the group approves a budget, account, and rollout.

## Network layout

Target VPC: `10.0.0.0/16`, two Availability Zones, and eight subnets:

| Subnet per AZ | Placement | Route / purpose |
|---|---|---|
| Public edge | Public | Public ALB; default route to Internet Gateway |
| Private web | Private | Frontend EC2 Auto Scaling Group; outbound package/image access through controlled NAT or VPC endpoints |
| Private app | Private | Backend EC2 and Internal ALB; owned by TV3 |
| Private data | Private | RDS/Redis; owned by TV2, no public route |

Use distinct, non-overlapping CIDRs in both AZs. Keep the public ALB as the only inbound internet entry. Route `/api/*` from Nginx to the Internal ALB; Route 53 is DNS, not a proxy. The frontend subnet must not have a public IP.

### Security-group flow

| Security group | Inbound allowed | Outbound |
|---|---|---|
| Public ALB | HTTPS 443 from approved internet ranges / WAF | Frontend target port 80 |
| Frontend EC2 | TCP 80 from Public ALB SG only | TCP 3000 to Internal ALB SG; approved HTTPS egress or endpoints |
| Internal ALB (TV3) | Application port only from Frontend EC2 SG | Backend target port |
| Backend EC2 (TV3) | TCP 3000 from Internal ALB SG only | PostgreSQL/Redis SG, SES endpoint, Stripe HTTPS via approved egress |
| Database (TV2) | PostgreSQL 5432 from Backend EC2 SG only | No public ingress |

Use security-group references instead of broad VPC CIDR rules where supported. Do not expose SSH to `0.0.0.0/0`; use Systems Manager or an approved bastion process. Secrets belong in Secrets Manager and instance IAM roles, never in the frontend bundle or image.

## Frontend container demo

The multi-stage [Dockerfile](../../../src/frontend/Dockerfile) builds the Vite SPA and serves it with Nginx. `/healthz` is an HTTP-only health check; `/api/*` is proxied to `API_UPSTREAM`.

```sh
cd src/frontend
docker build -t taskflow-frontend .
docker run --rm -p 8080:80 \
  -e API_UPSTREAM=http://host.docker.internal:3000 \
  taskflow-frontend
curl -fsS http://localhost:8080/healthz
```

On Linux, use `--add-host=host.docker.internal:host-gateway` if the host alias is not available. The API upstream must be reachable from the container. In AWS, set it to the private Internal ALB DNS name; do not make that ALB public.

ALB target group recommendation: HTTP port 80, health path `/healthz`, healthy threshold 2, unhealthy threshold 3. Keep the target group private and permit its health-check traffic only through the Public ALB security group.

## Amazon SES handoff

Local development uses a console mail adapter that prints verification, reset, and invitation links. It refuses to start as a production mailer. Before production, replace it with an SES adapter, verify the sender/domain, configure SPF/DKIM/DMARC, use an IAM role scoped to the sending identity, and avoid logging token-bearing URLs.

## Cost and proof checklist

- Keep the cloud design separate from the local demo. The full HA target (two AZs, ALBs, NAT, EC2) can exceed a student budget.
- For a demo, build/run the frontend container locally and capture the `curl /healthz` response.
- When deployed with approval, record the target-group health, EC2 placement, and security-group rules; do not infer availability from a diagram.
