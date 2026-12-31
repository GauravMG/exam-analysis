/** Base reference data required by every environment (idempotent). */
import type { PrismaClient } from '@prisma/client';
import { PERMISSIONS, SYSTEM_ROLES } from '../modules/rbac/permissions.js';
import { DEFAULT_TEMPLATES } from '../modules/notifications/templates.js';

export async function seedBase(prisma: PrismaClient) {
  for (const [code, [module, description]] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { code }, create: { code, module, description }, update: { module, description } });
  }
  const perms = await prisma.permission.findMany();
  const byCode = new Map(perms.map((p) => [p.code, p.id]));
  for (const [code, def] of Object.entries(SYSTEM_ROLES)) {
    const role = await prisma.role.upsert({ where: { code }, create: { code, name: def.name, description: def.description, isSystem: true }, update: { isSystem: true } });
    const existing = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (existing === 0 || code === 'SUPER_ADMIN') {
      await prisma.rolePermission.createMany({ data: def.permissions.map((p) => ({ roleId: role.id, permissionId: byCode.get(p)! })), skipDuplicates: true });
    }
  }
  for (const t of DEFAULT_TEMPLATES) {
    await prisma.notificationTemplate.upsert({
      where: { code: t.code },
      create: { code: t.code, name: t.name, subject: t.subject, bodyText: t.bodyText, variables: t.variables, isSystem: t.isSystem },
      update: { name: t.name, variables: t.variables, isSystem: t.isSystem },
    });
  }
  if ((await prisma.certificateTemplate.count()) === 0) {
    await prisma.certificateTemplate.create({
      data: {
        name: 'Classic',
        title: 'Certificate of Achievement',
        body: 'for successfully completing {{exam}} with a score of {{score}} out of {{maxScore}} ({{percentage}}%) on {{date}}.',
        signatoryName: 'Head of Examinations',
        signatoryTitle: 'ExamPrep Portal',
        accentColor: '#1d4ed8',
        showScore: true,
        isDefault: true,
      },
    });
  }
}
