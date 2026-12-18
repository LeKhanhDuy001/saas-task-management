const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || '/api/v1'

const SESSION_CHANGE_KEY = 'taskflow.auth.session-change'
const AUTH_LOCK_NAME = 'taskflow.browser-auth'

export const isMockMode =
  import.meta.env.VITE_AUTH_API_MODE === 'mock'

let accessToken: string | null = null
let refreshPromise: Promise<void> | null = null
let observedVersion: string | null | undefined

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

// Remove legacy browser-readable JWTs.
if (!isMockMode) {
  sessionStorage.removeItem('saas.accessToken')
  sessionStorage.removeItem('saas.refreshToken')
}

// Only a non-secret change marker is stored.
// No access or refresh token is stored in localStorage.

function readSessionVersion() {
  return localStorage.getItem(SESSION_CHANGE_KEY)
}

function sessionChangedError() {
  return new ApiError(
    'The browser session has changed.',
    401,
    'SESSION_CHANGED',
  )
}

function currentSessionVersion() {
  const version = readSessionVersion()

  if (observedVersion === undefined) {
    observedVersion = version
  }

  if (observedVersion !== version) {
    accessToken = null
    window.location.reload()
    throw sessionChangedError()
  }

  return version
}

function assertSessionVersion(
  expected: string | null,
) {
  if (currentSessionVersion() !== expected) {
    throw sessionChangedError()
  }
}

function publishSessionChange() {
  const version = crypto.randomUUID()

  localStorage.setItem(
    SESSION_CHANGE_KEY,
    version,
  )

  observedVersion = version
}

// Reload other tabs when the shared login session changes.
function onSessionStorageChange(event: StorageEvent) {
  if (
    event.storageArea === localStorage &&
    (
      event.key === SESSION_CHANGE_KEY ||
      event.key === null
    )
  ) {
    accessToken = null
    window.location.reload()
  }
}

if (!isMockMode) {
  window.addEventListener(
    'storage',
    onSessionStorageChange,
  )

  import.meta.hot?.dispose(() => {
    window.removeEventListener(
      'storage',
      onSessionStorageChange,
    )
  })
}

// Serialize cookie mutations across browser tabs.
async function withBrowserAuthLock<T>(
  action: () => Promise<T>,
): Promise<T> {
  if (!navigator.locks) {
    throw new ApiError(
      'A secure browser context with Web Locks support is required.',
      503,
      'AUTH_LOCK_UNAVAILABLE',
    )
  }

  const apiOrigin = new URL(
    API_BASE_URL,
    window.location.origin,
  ).origin

  if (apiOrigin !== window.location.origin) {
    throw new ApiError(
      'Browser authentication requires a same-origin API.',
      503,
      'AUTH_ORIGIN_MISMATCH',
    )
  }

  return navigator.locks.request(
    AUTH_LOCK_NAME,
    { mode: 'exclusive' },
    action,
  )
}

async function sendRequest(
  path: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(
      `${API_BASE_URL}${path}`,
      {
        ...init,
        credentials: 'same-origin',
      },
    )
  } catch (error) {
    if (error instanceof TypeError) {
      throw new ApiError(
        'Cannot connect to the Backend API.',
        0,
        'NETWORK_ERROR',
      )
    }

    throw error
  }
}

async function readResponse<T>(
  response: Response,
): Promise<T> {
  if (!response.ok) {
    const body = await response.json()
      .catch(() => null) as {
        message?: string
        code?: string
      } | null

    throw new ApiError(
      body?.message ??
        `Request failed (${response.status})`,
      response.status,
      body?.code,
    )
  }

  if (response.status === 204) {
    return undefined as T
  }

  return await response.json() as T
}

async function browserRequest<T>(
  action: 'login' | 'refresh' | 'logout',
  body?: unknown,
): Promise<T> {
  const response = await sendRequest(
    `/auth/browser/${action}`,
    {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body) }),
    },
  )

  return readResponse<T>(response)
}

export async function browserLogin<T>(
  credentials: {
    email: string
    password: string
  },
): Promise<T> {
  return withBrowserAuthLock(async () => {
    currentSessionVersion()

    const result = await browserRequest<{
      accessToken: string
      user: T
    }>('login', credentials)

    publishSessionChange()

    accessToken = result.accessToken

    return result.user
  })
}

export async function browserLogout(): Promise<void> {
  await withBrowserAuthLock(async () => {
    currentSessionVersion()

    // Do not report logout success before backend revocation.
    await browserRequest<{ loggedOut: true }>(
      'logout',
    )

    accessToken = null

    publishSessionChange()
  })
}

export async function refreshAccessToken(): Promise<void> {
  if (refreshPromise) {
    return refreshPromise
  }

  const version = currentSessionVersion()

  refreshPromise = withBrowserAuthLock(async () => {
    assertSessionVersion(version)

    const previousToken = accessToken

    try {
      const result = await browserRequest<{
        accessToken: string
      }>('refresh')

      assertSessionVersion(version)

      accessToken = result.accessToken
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401
      ) {
        accessToken = null

        // Do not loop on an unauthenticated bootstrap.
        if (previousToken) {
          window.location.reload()
        }
      }

      throw error
    }
  }).finally(() => {
    refreshPromise = null
  })

  return refreshPromise
}

export async function ensureAccessToken(): Promise<void> {
  currentSessionVersion()

  if (!accessToken) {
    await refreshAccessToken()
  }
}

// Existing business APIs continue using Bearer authentication.
export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  retryAfterRefresh = true,
): Promise<T> {
  const version = currentSessionVersion()

  const usedToken = accessToken
  const headers = new Headers(init.headers)

  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set(
      'Content-Type',
      'application/json',
    )
  }

  if (usedToken) {
    headers.set(
      'Authorization',
      `Bearer ${usedToken}`,
    )
  }

  const response = await sendRequest(
    path,
    {
      ...init,
      headers,
    },
  )

  assertSessionVersion(version)

  if (
    response.status === 401 &&
    retryAfterRefresh &&
    !path.startsWith('/auth/')
  ) {
    // A concurrent request may already have refreshed the token.
    if (!accessToken || accessToken === usedToken) {
      await refreshAccessToken()
    }

    assertSessionVersion(version)

    return apiRequest<T>(path, init, false)
  }

  const result = await readResponse<T>(response)

  assertSessionVersion(version)

  return result
}
