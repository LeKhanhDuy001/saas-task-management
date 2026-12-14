import { ApiError, apiRequest, clearTokens, isMockMode, saveTokens } from '../../../lib/api-client'

export type User = {
  id: string
  email: string
  fullName: string
  avatarUrl?: string | null
  isVerified: boolean
}

type MockState = {
  users: Array<User & { verificationToken?: string; resetToken?: string }>
  currentUserId: string | null
}

const STORAGE_KEY = 'saas.auth.mock'

function getMockState(): MockState {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) return JSON.parse(stored) as MockState

  const owner: User = {
    id: crypto.randomUUID(),
    email: 'owner@example.com',
    fullName: 'Demo Owner',
    isVerified: true,
  }
  const initial: MockState = {
    users: [owner],
    currentUserId: null,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial))
  return initial
}

function saveMockState(state: MockState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function mockUser(state: MockState) {
  return state.users.find((user) => user.id === state.currentUserId) ?? null
}

function cleanUser(user: User) {
  const { id, email, fullName, avatarUrl, isVerified } = user
  return { id, email, fullName, avatarUrl, isVerified }
}

export const authApi = {
  async register(input: { email: string; password: string; fullName: string }) {
    if (isMockMode) {
      const state = getMockState()
      const email = input.email.trim().toLowerCase()
      if (state.users.some((user) => user.email === email)) {
        throw new ApiError('An account with this email already exists', 409, 'CONFLICT')
      }
      const user: User & { verificationToken: string } = {
        id: crypto.randomUUID(),
        email,
        fullName: input.fullName.trim(),
        isVerified: false,
        verificationToken: [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join(''),
      }
      state.users.push(user)
      saveMockState(state)
      return cleanUser(user)
    }
    return apiRequest<User>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },

  async login(input: { email: string; password: string }) {
    if (isMockMode) {
      const state = getMockState()
      const user = state.users.find(
        (candidate) => candidate.email === input.email.trim().toLowerCase(),
      )
      if (!user) throw new ApiError('No demo account was found for this email', 401)
      if (!user.isVerified) {
        throw new ApiError('Verify your email before signing in', 401)
      }
      state.currentUserId = user.id
      saveMockState(state)
      return cleanUser(user)
    }
    const result = await apiRequest<{
      accessToken: string
      refreshToken: string
      user: User
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    saveTokens(result.accessToken, result.refreshToken)
    return result.user
  },

  async logout() {
    if (isMockMode) {
      const state = getMockState()
      state.currentUserId = null
      saveMockState(state)
      return
    }
    const refreshToken = sessionStorage.getItem('saas.refreshToken')
    try {
      if (refreshToken) {
        await apiRequest('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ token: refreshToken }),
        })
      }
    } finally {
      clearTokens()
    }
  },

  async verifyEmail(token: string) {
    if (isMockMode) {
      const state = getMockState()
      const user = state.users.find((candidate) => candidate.verificationToken === token)
      if (!user) throw new ApiError('Verification link is invalid or expired', 401)
      user.isVerified = true
      delete user.verificationToken
      saveMockState(state)
      return { verified: true }
    }
    return apiRequest<{ verified: true }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
  },

  async resendVerification(email: string) {
    if (isMockMode) {
      const state = getMockState()
      const user = state.users.find(
        (candidate) => candidate.email === email.trim().toLowerCase(),
      )
      if (user && !user.isVerified) {
        user.verificationToken = [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join('')
        saveMockState(state)
      }
      return { accepted: true }
    }
    return apiRequest<{ accepted: true }>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
  },

  async requestPasswordReset(email: string) {
    if (isMockMode) {
      const state = getMockState()
      const user = state.users.find(
        (candidate) => candidate.email === email.trim().toLowerCase(),
      )
      if (user) user.resetToken = crypto.randomUUID().replaceAll('-', '').repeat(2)
      saveMockState(state)
      return { accepted: true }
    }
    return apiRequest<{ accepted: true }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
  },

  async resetPassword(token: string, password: string) {
    if (isMockMode) {
      const state = getMockState()
      const user = state.users.find((candidate) => candidate.resetToken === token)
      if (!user) throw new ApiError('Reset link is invalid or expired', 401)
      delete user.resetToken
      saveMockState(state)
      return { reset: true }
    }
    return apiRequest<{ reset: true }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    })
  },

  async getProfile() {
    if (isMockMode) {
      const user = mockUser(getMockState())
      if (!user) throw new ApiError('Sign in to continue', 401)
      return cleanUser(user)
    }
    return apiRequest<User>('/users/me')
  },

  async updateProfile(fullName: string) {
    if (isMockMode) {
      const state = getMockState()
      const user = mockUser(state)
      if (!user) throw new ApiError('Sign in to continue', 401)
      user.fullName = fullName.trim()
      saveMockState(state)
      return cleanUser(user)
    }
    return apiRequest<User>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify({ fullName }),
    })
  },

  async simulateVerification(email: string) {
    const state = getMockState()
    const user = state.users.find(
      (candidate) => candidate.email === email.trim().toLowerCase(),
    )
    if (!user?.verificationToken) {
      throw new ApiError('No pending verification was found for this email', 404)
    }
    return this.verifyEmail(user.verificationToken)
  },

  async simulatePasswordReset(email: string) {
    const state = getMockState()
    const user = state.users.find(
      (candidate) => candidate.email === email.trim().toLowerCase(),
    )
    if (!user?.resetToken) {
      throw new ApiError('No password reset request was found for this email', 404)
    }
    return user.resetToken
  },
}
