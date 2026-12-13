
import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

// ==================================================
// 1. KIỂM TRA KẾT NỐI DATABASE
// ==================================================

const connectionString = process.env.DIRECT_URL;

if (!connectionString) {
  throw new Error('DIRECT_URL chưa được cấu hình trong .env');
}

const url = new URL(connectionString);

// Permit only the approved Neon development database or the isolated local Compose database.
const developmentHost =
  'ep-nameless-bonus-bimb37cf.c-5.ap-southeast-1.aws.neon.tech';
const localDevelopmentTarget =
  ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
  url.pathname === '/saas_task';
const neonDevelopmentTarget =
  url.hostname === developmentHost && url.pathname === '/neondb';

if (!localDevelopmentTarget && !neonDevelopmentTarget) {
  throw new Error('Seed is restricted to the approved local or Neon development database.');
}

// ==================================================
// 2. KHỞI TẠO PRISMA CLIENT 7
// ==================================================

const adapter = new PrismaPg({
  connectionString,
});

const prisma = new PrismaClient({
  adapter,
});

// ==================================================
// 3. DỮ LIỆU ROLES
// ==================================================

const roles = [
  {
    name: 'Owner',
    description: 'Chủ sở hữu Workspace',
  },
  {
    name: 'Admin',
    description: 'Quản trị viên Workspace',
  },
  {
    name: 'Member',
    description: 'Thành viên Workspace',
  },
];

// ==================================================
// 4. DỮ LIỆU PLANS
// ==================================================

const plans = [
  {
    name: 'Free',
    billingCycle: 'monthly',
    price: '0.00',
    maxMembers: 3,
    maxBoards: 3,
    maxStorageMb: 100,
    features: {
      checklists: true,
      labels: true,
      attachments: true,
      advancedDashboard: false,
    },
  },
  {
    name: 'Pro',
    billingCycle: 'monthly',
    price: '9.99',
    maxMembers: 30,
    maxBoards: 50,
    maxStorageMb: 10240,
    features: {
      checklists: true,
      labels: true,
      attachments: true,
      advancedDashboard: true,
    },
  },
];

// ==================================================
// 5. THỰC HIỆN SEED DATA
// ==================================================

async function main() {
  console.log('Starting database seed...');
  console.log('Database:', url.pathname.slice(1));
  console.log('Host:', url.hostname);

  // BR13: role definitions are workspace-scoped records used by membership checks.
  // Transaction đảm bảo toàn bộ dữ liệu
  // được tạo thành công hoặc rollback khi lỗi.
  await prisma.$transaction(async (tx) => {

    // ---------- SEED ROLES ----------
    for (const role of roles) {
      await tx.role.upsert({
        where: {
          name: role.name,
        },

        update: {
          description: role.description,
        },

        create: role,
      });

      console.log(`Role ready: ${role.name}`);
    }

    // ---------- SEED PLANS ----------
    for (const plan of plans) {
      await tx.plan.upsert({
        where: {
          name_billingCycle: {
            name: plan.name,
            billingCycle: plan.billingCycle,
          },
        },

        // Không ghi đè giá của gói đã tồn tại
        update: {},

        create: plan,
      });

      console.log(`Plan ready: ${plan.name}`);
    }
  });

  // ==================================================
  // 6. KIỂM TRA DỮ LIỆU SAU KHI SEED
  // ==================================================

  const savedRoles = await prisma.role.findMany({
    orderBy: {
      name: 'asc',
    },
  });

  const savedPlans = await prisma.plan.findMany({
    orderBy: {
      name: 'asc',
    },
  });

  console.log('\n========== ROLES ==========');

  console.table(
    savedRoles.map((role) => ({
      name: role.name,
      description: role.description,
    })),
  );

  console.log('\n========== PLANS ==========');

  console.table(
    savedPlans.map((plan) => ({
      name: plan.name,
      price: plan.price.toString(),
      billingCycle: plan.billingCycle,
      maxMembers: plan.maxMembers,
      maxBoards: plan.maxBoards,
      maxStorageMb: plan.maxStorageMb,
    })),
  );

  console.log('\nDatabase seed completed successfully!');
}

// ==================================================
// 7. CHẠY CHƯƠNG TRÌNH VÀ ĐÓNG KẾT NỐI
// ==================================================

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
