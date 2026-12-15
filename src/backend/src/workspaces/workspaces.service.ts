import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { ENTITLEMENT_PORT, type EntitlementPort } from '../billing/entitlement.port.js';
import { AuthMailerService } from '../auth/auth-mailer.service.js';
import { normalizeEmail } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../common/authenticated-user.js';
import type { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import type { UpdateWorkspaceDto } from './dto/update-workspace.dto.js';
import type { InviteMemberDto } from './dto/invite-member.dto.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: AuthMailerService,
    @Inject(ENTITLEMENT_PORT) private readonly entitlements: Pick<EntitlementPort, 'getMemberLimit'>,
  ) {}

  // BR12-BR14, BR56: the authenticated user's memberships define visible tenants.
  async list(user: AuthenticatedUser) {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId: user.id },
      include: {
        workspace: true,
        role: { select: { name: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map(({ workspace, role }) => ({
      ...workspace,
      role: role.name.toUpperCase(),
    }));
  }

  // BR09-BR11, BR44: verified users become Owner and receive the active Free plan.
  async create(user: AuthenticatedUser, input: CreateWorkspaceDto) {
    const verifiedUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { isVerified: true },
    });
    if (!verifiedUser?.isVerified) {
      throw new ForbiddenException('Verify your email before creating a Workspace');
    }

    const name = input.name.trim();
    if (!name) throw new ConflictException('Workspace name cannot be empty');
    const slug = input.slug ?? slugify(name);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [ownerRole, freePlan] = await Promise.all([
          tx.role.findUnique({ where: { name: 'Owner' } }),
          tx.plan.findFirst({
            where: { name: 'Free', isActive: true },
            orderBy: { price: 'asc' },
          }),
        ]);
        if (!ownerRole || !freePlan) {
          throw new InternalServerErrorException(
            'Owner role and active Free plan must be seeded before creating Workspaces',
          );
        }
        const workspace = await tx.workspace.create({
          data: { name, slug, ownerId: user.id },
        });
        await tx.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            roleId: ownerRole.id,
          },
        });
        await tx.subscription.create({
          data: {
            workspaceId: workspace.id,
            planId: freePlan.id,
            status: 'active',
          },
        });
        return { ...workspace, role: 'OWNER' as const };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Workspace slug is already in use');
      }
      throw error;
    }
  }

  // BR11, BR57: updates are exposed only behind the workspace role guard.
  async update(
    workspaceId: string,
    input: UpdateWorkspaceDto,
  ) {
    if (input.name !== undefined && !input.name.trim()) {
      throw new ConflictException('Workspace name cannot be empty');
    }
    try {
      return await this.prisma.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(input.name === undefined ? {} : { name: input.name.trim() }),
          ...(input.slug === undefined ? {} : { slug: input.slug }),
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Workspace slug is already in use');
      }
      if (isNotFoundError(error)) throw new NotFoundException('Workspace not found');
      throw error;
    }
  }

  // BR21, BR60: require an exact slug confirmation and preserve billing history.
  async delete(workspaceId: string, confirmation: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        subscriptions: {
          include: {
            plan: { select: { name: true } },
            invoices: { select: { id: true }, take: 1 },
          },
        },
      },
    });
    if (!workspace) throw new NotFoundException('Workspace not found');
    if (confirmation !== workspace.slug) {
      throw new ConflictException('Confirmation must match the Workspace slug');
    }
    if (
      workspace.subscriptions.some(
        (subscription) =>
          subscription.plan.name !== 'Free' || subscription.invoices.length > 0,
      )
    ) {
      throw new ConflictException(
        'Workspace with paid plan or billing history cannot be permanently deleted',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.deleteMany({ where: { workspaceId } });
      await tx.workspace.delete({ where: { id: workspaceId } });
    });
    return { deleted: true };
  }

  // BR12-BR14, BR56: return members only after the backend membership guard passes.
  async members(workspaceId: string) {
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, avatarUrl: true },
        },
        role: { select: { name: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });
    return members.map(({ user, role, joinedAt }) => ({
      ...user,
      role: role.name.toUpperCase(),
      joinedAt,
    }));
  }

  // BR15, BR18: only Owner/Admin can invite; Admin invitations are limited to Members.
  async invite(
    workspaceId: string,
    actor: AuthenticatedUser,
    input: InviteMemberDto,
  ) {
    const membership = await this.requireRole(workspaceId, actor.id, [
      'OWNER',
      'ADMIN',
    ]);
    const roleName = input.role === 'ADMIN' ? 'Admin' : 'Member';
    if (membership.role.name === 'Admin' && roleName !== 'Member') {
      throw new ForbiddenException('Admins can only invite Members');
    }
    const email = normalizeEmail(input.email);
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (
      existingUser &&
      (await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId, userId: existingUser.id },
        },
      }))
    ) {
      throw new ConflictException('User is already a Workspace member');
    }
    const role = await this.prisma.role.findUnique({ where: { name: roleName } });
    if (!role) {
      throw new InternalServerErrorException('Workspace roles have not been seeded');
    }

    const token = randomBytes(32).toString('hex');
    const invitation = await this.prisma.workspaceInvitation.create({
      data: {
        workspaceId,
        invitedBy: actor.id,
        email,
        roleId: role.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      },
      select: { id: true, expiresAt: true },
    });
    const workspace = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { name: true },
    });
    await this.mailer.sendWorkspaceInvitation(email, workspace.name, token);
    return { id: invitation.id, status: 'pending', expiresAt: invitation.expiresAt };
  }

  // BR16-BR17, BR58: lock the tenant row while validating invite and plan capacity.
  async acceptInvitation(user: AuthenticatedUser, token: string) {
    const invitation = await this.prisma.workspaceInvitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { workspace: true, role: true },
    });
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.expiresAt <= new Date()
    ) {
      throw new NotFoundException('Invitation is invalid or expired');
    }
    const invitee = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, isVerified: true },
    });
    if (!invitee?.isVerified || normalizeEmail(invitee.email) !== invitation.email) {
      throw new ForbiddenException(
        'A verified account matching the invited email is required',
      );
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${invitation.workspaceId}::uuid FOR UPDATE`;
      const currentInvitation = await tx.workspaceInvitation.findUnique({
        where: { id: invitation.id },
      });
      if (
        !currentInvitation ||
        currentInvitation.acceptedAt ||
        currentInvitation.expiresAt <= now
      ) {
        throw new NotFoundException('Invitation is invalid or expired');
      }
      const existing = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: invitation.workspaceId,
            userId: user.id,
          },
        },
      });
      if (existing) throw new ConflictException('Already a Workspace member');

      const maxMembers = await this.entitlements.getMemberLimit(
        invitation.workspaceId,
        tx,
      );
      const memberCount = await tx.workspaceMember.count({
        where: { workspaceId: invitation.workspaceId },
      });
      if (memberCount >= maxMembers) {
        throw new ConflictException('Workspace member limit has been reached');
      }

      const markedAccepted = await tx.workspaceInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (markedAccepted.count !== 1) {
        throw new NotFoundException('Invitation is invalid or expired');
      }
      await tx.workspaceMember.create({
        data: {
          workspaceId: invitation.workspaceId,
          userId: user.id,
          roleId: invitation.roleId,
        },
      });
    });
    return { accepted: true, workspaceId: invitation.workspaceId };
  }

  // BR13, BR18: protect the Owner and prevent Admins from granting elevated access.
  async changeMemberRole(
    workspaceId: string,
    actor: AuthenticatedUser,
    targetUserId: string,
    newRole: 'ADMIN' | 'MEMBER',
  ) {
    const actorMembership = await this.requireRole(workspaceId, actor.id, [
      'OWNER',
      'ADMIN',
    ]);
    const target = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      include: { role: { select: { name: true } } },
    });
    if (!target) throw new NotFoundException('Workspace member not found');
    if (target.role.name === 'Owner') {
      throw new ForbiddenException('Workspace ownership cannot be changed here');
    }
    if (actorMembership.role.name === 'Admin' && target.role.name === 'Admin') {
      throw new ForbiddenException('Admins cannot manage other Admins');
    }
    if (actorMembership.role.name === 'Admin' && newRole === 'ADMIN') {
      throw new ForbiddenException('Admins cannot promote members to Admin');
    }
    const role = await this.prisma.role.findUnique({
      where: { name: newRole === 'ADMIN' ? 'Admin' : 'Member' },
    });
    if (!role) {
      throw new InternalServerErrorException('Workspace roles have not been seeded');
    }
    return this.prisma.workspaceMember.update({
      where: { id: target.id },
      data: { roleId: role.id },
      include: { role: { select: { name: true } } },
    });
  }

  // BR18-BR19: protect the Owner and restrict Admin management to Members.
  async removeMember(
    workspaceId: string,
    actor: AuthenticatedUser,
    targetUserId: string,
  ) {
    const actorMembership = await this.requireRole(workspaceId, actor.id, [
      'OWNER',
      'ADMIN',
    ]);
    const target = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      include: { role: { select: { name: true } } },
    });
    if (!target) throw new NotFoundException('Workspace member not found');
    if (target.role.name === 'Owner') {
      throw new ForbiddenException('The Workspace Owner cannot be removed');
    }
    if (actorMembership.role.name === 'Admin' && target.role.name === 'Admin') {
      throw new ForbiddenException('Admins cannot remove other Admins');
    }
    await this.prisma.workspaceMember.delete({ where: { id: target.id } });
    return { removed: true };
  }

  // BR20: an Owner must transfer ownership before leaving.
  async leave(workspaceId: string, user: AuthenticatedUser) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: user.id } },
      include: { role: { select: { name: true } } },
    });
    if (!membership) throw new NotFoundException('Workspace membership not found');
    if (membership.role.name === 'Owner') {
      throw new ConflictException(
        'Transfer Workspace ownership before leaving the Workspace',
      );
    }
    await this.prisma.workspaceMember.delete({ where: { id: membership.id } });
    return { left: true };
  }

  // BR20: update both role assignments and ownerId in one transaction.
  async transferOwnership(
    workspaceId: string,
    owner: AuthenticatedUser,
    newOwnerId: string,
  ) {
    const ownerMembership = await this.requireRole(workspaceId, owner.id, ['OWNER']);
    const nextOwner = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: newOwnerId },
      },
    });
    if (!nextOwner || newOwnerId === owner.id) {
      throw new NotFoundException('New Owner must be another Workspace member');
    }
    const [adminRole, ownerRole] = await Promise.all([
      this.prisma.role.findUnique({ where: { name: 'Admin' } }),
      this.prisma.role.findUnique({ where: { name: 'Owner' } }),
    ]);
    if (!adminRole || !ownerRole) {
      throw new InternalServerErrorException('Workspace roles have not been seeded');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.update({
        where: { id: ownerMembership.id },
        data: { roleId: adminRole.id },
      });
      await tx.workspaceMember.update({
        where: { id: nextOwner.id },
        data: { roleId: ownerRole.id },
      });
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { ownerId: newOwnerId },
      });
    });
    return { ownerId: newOwnerId };
  }

  private async requireRole(
    workspaceId: string,
    userId: string,
    allowedRoles: string[],
  ) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { role: { select: { name: true } } },
    });
    if (!membership || !allowedRoles.includes(membership.role.name.toUpperCase())) {
      throw new ForbiddenException('Insufficient Workspace permissions');
    }
    return membership;
  }
}

function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 160)
    .replace(/-+$/g, '');
  if (slug.length < 2) {
    throw new ConflictException('Workspace name must produce a valid slug');
  }
  return slug;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  return isPrismaError(error, 'P2002');
}

function isNotFoundError(error: unknown): boolean {
  return isPrismaError(error, 'P2025');
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
