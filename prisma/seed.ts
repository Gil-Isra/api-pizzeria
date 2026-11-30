import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Iniciando el proceso de siembra (seed)...');

  // 1. Limpieza de datos existentes respetando el orden de llaves foráneas.
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.cashRegister.deleteMany();
  await prisma.product.deleteMany();
  await prisma.user.deleteMany();
  await prisma.branch.deleteMany();

  // 2. Crea una sucursal principal.
  const branch = await prisma.branch.create({
    data: {
      name: 'Sucursal Centro',
      address: 'Av. Principal #123, Col. Centro',
    },
  });
  console.log(`✅ Sucursal creada: ${branch.name} (ID: ${branch.id})`);

  const hashedPassword = await bcrypt.hash('123456', 10);

  // 3. Crea el Administrador General (verificado por defecto).
  const adminGeneral = await prisma.user.create({
    data: {
      name: 'Administrador General',
      email: 'admin@pizzeria.com',
      password: hashedPassword,
      role: Role.ADMIN_GENERAL,
      active: true,
      emailVerified: true,
      verificationTokenHash: null,
      verificationExpiresAt: null,
      branchId: null,
    },
  });
  console.log(`👑 Admin General creado: ${adminGeneral.email}`);

  // 4. Crea el Gerente de la sucursal.
  const gerente = await prisma.user.create({
    data: {
      name: 'Gerente Sucursal',
      email: 'gerente.centro@pizzeria.com',
      password: hashedPassword,
      role: Role.GERENTE,
      active: true,
      emailVerified: true,
      verificationTokenHash: null,
      verificationExpiresAt: null,
      branchId: branch.id,
    },
  });
  console.log(
    `👔 Gerente creado: ${gerente.email} para la sucursal ${branch.name}`,
  );

  // 5. Crea un usuario por cada rol restante (CAJERO, COCINA, REPARTIDOR).
  const rolesRestantes: Role[] = [Role.CAJERO, Role.COCINA, Role.REPARTIDOR];

  for (const role of rolesRestantes) {
    const user = await prisma.user.create({
      data: {
        name: `Usuario ${role.toLowerCase()}`,
        email: `${role.toLowerCase()}.centro@pizzeria.com`,
        password: hashedPassword,
        role,
        active: true,
        emailVerified: true,
        verificationTokenHash: null,
        verificationExpiresAt: null,
        branchId: branch.id,
      },
    });
    console.log(`👤 Usuario con rol ${role} creado: ${user.email}`);
  }

  console.log('✨ ¡Base de datos sembrada con éxito!');
}

main()
  .catch((e) => {
    console.error('❌ Error durante la siembra:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });