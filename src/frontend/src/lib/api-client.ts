const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1'
const ACCESS_TOKEN_KEY = 'saas.accessToken'
const REFRESH_TOKEN_KEY = 'saas.refreshToken'

export const isMockMode = import.meta.env.VITE_AUTH_API_MODE === 'mock'

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(
    message: string,
    status: number,
    code?: string,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'ApiError'
  }
}

export function saveTokens(accessToken: string, refreshToken: string) {
  sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken)
  sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken)
}

export function clearTokens() {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY)
  sessionStorage.removeItem(REFRESH_TOKEN_KEY)
}

export function hasRefreshToken() {
  return Boolean(sessionStorage.getItem(REFRESH_TOKEN_KEY))
}

// BR14, BR22, BR56-BR57: send verified bearer identity; backend enforces tenant access.
export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  retryAfterRefresh = true,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new ApiError(
        'Cannot connect to the Backend API. Make sure the NestJS server is running on port 3000.',
        0,
        'NETWORK_ERROR',
      )
    }
    throw error
  }

  if (response.status === 401 && retryAfterRefresh && hasRefreshToken()) {
    await refreshAccessToken()
    return apiRequest<T>(path, init, false)
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { message?: string; code?: string }
      | null
    const statusMessage =
      response.status === 502
        ? 'The Backend API is unavailable. Restart the NestJS server and try again.'
        : `Request failed (${response.status})`
    throw new ApiError(
      body?.message ?? statusMessage,
      response.status,
      body?.code,
    )
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export async function refreshAccessToken() {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY)
  if (!refreshToken) throw new ApiError('Sign in to continue', 401, 'UNAUTHORIZED')

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: refreshToken }),
    })
  } catch (error) {
    clearTokens()
    if (error instanceof TypeError) {
      throw new ApiError(
        'Cannot connect to the Backend API. Make sure the NestJS server is running on port 3000.',
        0,
        'NETWORK_ERROR',
      )
    }
    throw error
  }
  if (!response.ok) {
    clearTokens()
    throw new ApiError('Your session expired. Please sign in again.', 401, 'UNAUTHORIZED')
  }
  const tokens = (await response.json()) as {
    accessToken: string
    refreshToken: string
  }
  saveTokens(tokens.accessToken, tokens.refreshToken)
}
