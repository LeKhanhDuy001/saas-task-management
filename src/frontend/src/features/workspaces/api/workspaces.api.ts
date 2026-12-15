import { authApi, type User } from '../../auth/api/auth.api'
import { ApiError, apiRequest, isMockMode } from '../../../lib/api-client'

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER'

export type Workspace = {
  id: string
  name: string
  slug: string
  ownerId: string
  role: WorkspaceRole
}

export type WorkspaceMember = Pick<User, 'id' | 'email' | 'fullName' | 'avatarUrl'> & {
  role: WorkspaceRole
  joinedAt: string
}

type MockWorkspaceState = {
  workspaces: Workspace[]
  members: Record<string, WorkspaceMember[]>
}

type MockInvitation = {
  id: string
  workspaceId: string
  email: string
  role: Exclude<WorkspaceRole, 'OWNER'>
  token: string
  expiresAt: string
  accepted: boolean
}

const WORKSPACE_KEY = 'saas.workspace.mock'
const INVITATION_KEY = 'saas.invitations.mock'

async function mockUser() {
  return authApi.getProfile()
}

async function getMockState(user: User): Promise<MockWorkspaceState> {
  const saved = localStorage.getItem(WORKSPACE_KEY)
  if (saved) return JSON.parse(saved) as MockWorkspaceState
  const workspaceId = crypto.randomUUID()
  const initial: MockWorkspaceState = {
    workspaces: [
      {
        id: workspaceId,
        name: 'Demo Workspace',
        slug: 'demo-workspace',
        ownerId: user.id,
        role: 'OWNER',
      },
    ],
    members: {
      [workspaceId]: [
        {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
          role: 'OWNER',
          joinedAt: new Date().toISOString(),
        },
      ],
    },
  }
  saveMockState(initial)
  return initial
}

function saveMockState(state: MockWorkspaceState) {
  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(state))
}

function getMockInvitations(): MockInvitation[] {
  return JSON.parse(localStorage.getItem(INVITATION_KEY) ?? '[]') as MockInvitation[]
}

function saveMockInvitations(invitations: MockInvitation[]) {
  localStorage.setItem(INVITATION_KEY, JSON.stringify(invitations))
}

function requireMember(state: MockWorkspaceState, workspaceId: string, userId: string) {
  const member = state.members[workspaceId]?.find((candidate) => candidate.id === userId)
  if (!member) throw new ApiError('You are not a member of this Workspace', 403, 'FORBIDDEN')
  return member
}

export const workspacesApi = {
  async list() {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      return state.workspaces.filter((workspace) =>
        state.members[workspace.id]?.some((member) => member.id === user.id),
      )
    }
    return apiRequest<Workspace[]>('/workspaces')
  },

  async create(input: { name: string; slug: string }) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      if (state.workspaces.some((workspace) => workspace.slug === input.slug)) {
        throw new ApiError('Workspace slug is already in use', 409, 'CONFLICT')
      }
      const workspace: Workspace = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        slug: input.slug,
        ownerId: user.id,
        role: 'OWNER',
      }
      state.workspaces.push(workspace)
      state.members[workspace.id] = [
        {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
          role: 'OWNER',
          joinedAt: new Date().toISOString(),
        },
      ]
      saveMockState(state)
      return workspace
    }
    return apiRequest<Workspace>('/workspaces', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },

  async update(workspaceId: string, input: { name: string; slug: string }) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const member = requireMember(state, workspaceId, user.id)
      if (member.role === 'MEMBER') throw new ApiError('Insufficient Workspace permissions', 403)
      const workspace = state.workspaces.find((item) => item.id === workspaceId)
      if (!workspace) throw new ApiError('Workspace not found', 404)
      if (state.workspaces.some((item) => item.slug === input.slug && item.id !== workspaceId)) {
        throw new ApiError('Workspace slug is already in use', 409)
      }
      Object.assign(workspace, { name: input.name.trim(), slug: input.slug })
      saveMockState(state)
      return workspace
    }
    return apiRequest<Workspace>(`/workspaces/${workspaceId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
  },

  async delete(workspaceId: string, confirmation: string) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const member = requireMember(state, workspaceId, user.id)
      const workspace = state.workspaces.find((item) => item.id === workspaceId)
      if (member.role !== 'OWNER') throw new ApiError('Only the Owner can delete this Workspace', 403)
      if (!workspace || workspace.slug !== confirmation) {
        throw new ApiError('Confirmation must match the Workspace slug', 409)
      }
      state.workspaces = state.workspaces.filter((item) => item.id !== workspaceId)
      delete state.members[workspaceId]
      saveMockState(state)
      return { deleted: true as const }
    }
    return apiRequest<{ deleted: true }>(`/workspaces/${workspaceId}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmation }),
    })
  },

  async members(workspaceId: string) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      requireMember(state, workspaceId, user.id)
      return state.members[workspaceId] ?? []
    }
    return apiRequest<WorkspaceMember[]>(`/workspaces/${workspaceId}/members`)
  },

  async invite(
    workspaceId: string,
    input: { email: string; role: Exclude<WorkspaceRole, 'OWNER'> },
  ) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const actor = requireMember(state, workspaceId, user.id)
      if (!['OWNER', 'ADMIN'].includes(actor.role)) {
        throw new ApiError('Only Owners and Admins can invite members', 403)
      }
      if (actor.role === 'ADMIN' && input.role !== 'MEMBER') {
        throw new ApiError('Admins can only invite Members', 403)
      }
      if (state.members[workspaceId].some((member) => member.email === input.email.toLowerCase())) {
        throw new ApiError('User is already a Workspace member', 409)
      }
      const invitation: MockInvitation = {
        id: crypto.randomUUID(),
        workspaceId,
        email: input.email.trim().toLowerCase(),
        role: input.role,
        token: [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join(''),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        accepted: false,
      }
      saveMockInvitations([...getMockInvitations(), invitation])
      return { id: invitation.id, status: 'pending', expiresAt: invitation.expiresAt, token: invitation.token }
    }
    return apiRequest<{ id: string; status: string; expiresAt: string }>(
      `/workspaces/${workspaceId}/invitations`,
      { method: 'POST', body: JSON.stringify(input) },
    )
  },

  async acceptInvitation(token: string) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const invitations = getMockInvitations()
      const invitation = invitations.find((item) => item.token === token)
      if (!invitation || invitation.accepted || new Date(invitation.expiresAt) <= new Date()) {
        throw new ApiError('Invitation is invalid or expired', 404)
      }
      if (invitation.email !== user.email.toLowerCase()) {
        throw new ApiError('Sign in with the invited email address', 403)
      }
      const members = state.members[invitation.workspaceId] ?? []
      if (members.some((member) => member.id === user.id)) {
        throw new ApiError('Already a Workspace member', 409)
      }
      members.push({
        ...user,
        role: invitation.role,
        joinedAt: new Date().toISOString(),
      })
      state.members[invitation.workspaceId] = members
      invitation.accepted = true
      saveMockState(state)
      saveMockInvitations(invitations)
      return { accepted: true as const, workspaceId: invitation.workspaceId }
    }
    return apiRequest<{ accepted: true; workspaceId: string }>('/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
  },

  async changeRole(workspaceId: string, userId: string, role: 'ADMIN' | 'MEMBER') {
    if (isMockMode) {
      const actor = await mockUser()
      const state = await getMockState(actor)
      const actorMembership = requireMember(state, workspaceId, actor.id)
      if (!['OWNER', 'ADMIN'].includes(actorMembership.role)) {
        throw new ApiError('Insufficient Workspace permissions', 403)
      }
      const target = state.members[workspaceId].find((item) => item.id === userId)
      if (!target || target.role === 'OWNER') throw new ApiError('Member not found', 404)
      if (actorMembership.role === 'ADMIN' && target.role === 'ADMIN') {
        throw new ApiError('Admins cannot manage other Admins', 403)
      }
      target.role = role
      saveMockState(state)
      return target
    }
    return apiRequest<WorkspaceMember>(
      `/workspaces/${workspaceId}/members/${userId}/role`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
    )
  },

  async removeMember(workspaceId: string, userId: string) {
    if (isMockMode) {
      const actor = await mockUser()
      const state = await getMockState(actor)
      const actorMembership = requireMember(state, workspaceId, actor.id)
      if (!['OWNER', 'ADMIN'].includes(actorMembership.role)) {
        throw new ApiError('Insufficient Workspace permissions', 403)
      }
      const target = state.members[workspaceId].find((item) => item.id === userId)
      if (!target || target.role === 'OWNER') throw new ApiError('Member not found', 404)
      if (actorMembership.role === 'ADMIN' && target.role === 'ADMIN') {
        throw new ApiError('Admins cannot remove other Admins', 403)
      }
      state.members[workspaceId] = state.members[workspaceId].filter((item) => item.id !== userId)
      saveMockState(state)
      return { removed: true as const }
    }
    return apiRequest<{ removed: true }>(
      `/workspaces/${workspaceId}/members/${userId}`,
      { method: 'DELETE' },
    )
  },

  async leave(workspaceId: string) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const member = requireMember(state, workspaceId, user.id)
      if (member.role === 'OWNER') {
        throw new ApiError('Transfer Workspace ownership before leaving', 409)
      }
      state.members[workspaceId] = state.members[workspaceId].filter((item) => item.id !== user.id)
      state.workspaces = state.workspaces.filter((workspace) => workspace.id !== workspaceId)
      saveMockState(state)
      return { left: true as const }
    }
    return apiRequest<{ left: true }>(`/workspaces/${workspaceId}/leave`, {
      method: 'POST',
    })
  },

  async transferOwnership(workspaceId: string, userId: string) {
    if (isMockMode) {
      const user = await mockUser()
      const state = await getMockState(user)
      const oldOwner = requireMember(state, workspaceId, user.id)
      const newOwner = state.members[workspaceId].find((member) => member.id === userId)
      if (oldOwner.role !== 'OWNER' || !newOwner) {
        throw new ApiError('Only the Owner can transfer ownership to a member', 403)
      }
      oldOwner.role = 'ADMIN'
      newOwner.role = 'OWNER'
      const workspace = state.workspaces.find((item) => item.id === workspaceId)
      if (workspace) workspace.ownerId = newOwner.id
      saveMockState(state)
      return { ownerId: newOwner.id }
    }
    return apiRequest<{ ownerId: string }>(
      `/workspaces/${workspaceId}/transfer-ownership`,
      { method: 'POST', body: JSON.stringify({ userId }) },
    )
  },
}
