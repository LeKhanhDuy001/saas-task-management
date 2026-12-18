import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import { BillingPage } from './features/billing/pages/BillingPage'
import { WorkspaceTasks } from './features/boards/WorkspaceTasks'
import { TaskBoard } from './features/boards/TaskBoard'
import { authApi, type User } from './features/auth/api/auth.api'
import { ApiError, isMockMode } from './lib/api-client'
import {
  workspacesApi,
  type Workspace,
  type WorkspaceMember,
  type WorkspaceRole,
} from './features/workspaces/api/workspaces.api'

type AuthScreen =
  | 'login'
  | 'register'
  | 'forgot'
  | 'verify-pending'
  | 'verify-link'
  | 'resend-verification'
  | 'reset-link'
  | 'accept-invite'

type Notice = { kind: 'success' | 'error'; message: string }

const query = new URLSearchParams(window.location.search)
const tokenFromUrl = query.get('token') ?? ''

type BillingReturn = {
  result: 'success' | 'cancel' | 'portal'
  workspaceId: string
}

function readBillingReturn(): BillingReturn | null {
  const result = query.get('billing')
  const workspaceId = query.get('workspaceId')

  if (
    (result !== 'success' && result !== 'cancel' && result !== 'portal') ||
    !workspaceId
  ) {
    return null
  }

  return { result, workspaceId }
}

const initialBillingReturn = readBillingReturn()

function findBillingWorkspace(
  items: Workspace[],
  billingReturn: BillingReturn | null,
) {
  return items.find(
    (workspace) =>
      workspace.id === billingReturn?.workspaceId &&
      workspace.role === 'OWNER',
  )
}
const initialScreen: AuthScreen =
  window.location.pathname.endsWith('/verify-email') ? 'verify-link'
    : window.location.pathname.endsWith('/reset-password') ? 'reset-link'
      : window.location.pathname.endsWith('/accept-invitation') ? 'accept-invite'
        : 'login'

// BR08-BR20, BR56-BR60: the account UI exposes only the API-authorized tenant actions.
function App() {
  const [showTasks, setShowTasks] = useState(false)
  const [showBilling, setShowBilling] = useState(
    Boolean(initialBillingReturn),
  )

  const [billingReturn, setBillingReturn] =
    useState<BillingReturn | null>(initialBillingReturn)
  const [user, setUser] = useState<User | null>(null)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [members, setMembers] = useState<WorkspaceMember[]>([])
  const [screen, setScreen] = useState<AuthScreen>(initialScreen)
  const [pendingEmail, setPendingEmail] = useState('')
  const [token, setToken] = useState(tokenFromUrl)
  const [loading, setLoading] = useState(true)
  const [restoreError, setRestoreError] =
    useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const selectedWorkspace = workspaces.find((workspace) => workspace.id === selectedId) ?? null
  const selectedRole: WorkspaceRole | undefined = selectedWorkspace?.role

  useEffect(() => {
    let active = true
    authApi.getProfile()
      .then(async (profile) => {
        const items = await workspacesApi.list()
        if (!active) return
        setUser(profile)
        setWorkspaces(items)

        const billingWorkspace = findBillingWorkspace(
          items,
          initialBillingReturn,
        )

        setSelectedId(
          billingWorkspace?.id ?? items[0]?.id ?? '',
        )

        if (initialBillingReturn) {
          setShowBilling(Boolean(billingWorkspace))
        }
      })
      .catch((error: unknown) => {
        if (!active) return

        if (
          error instanceof ApiError &&
          error.status === 401
        ) {
          setUser(null)
        } else {
          setRestoreError(messageOf(error))
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!user || !selectedId) return
    workspacesApi.members(selectedId)
      .then(setMembers)
      .catch((error: unknown) => setNotice({ kind: 'error', message: messageOf(error) }))
  }, [user, selectedId])

  async function run<T>(action: () => Promise<T>, successMessage?: string) {
    setBusy(true)
    setNotice(null)
    try {
      const result = await action()
      if (successMessage) setNotice({ kind: 'success', message: successMessage })
      return result
    } catch (error) {
      setNotice({ kind: 'error', message: messageOf(error) })
      return null
    } finally {
      setBusy(false)
    }
  }

  async function completeSignIn() {
    const profile = await authApi.getProfile()
    const items = await workspacesApi.list()
    setUser(profile)
    setWorkspaces(items)

    const billingWorkspace = findBillingWorkspace(
      items,
      billingReturn,
    )

    setSelectedId(
      billingWorkspace?.id ?? items[0]?.id ?? '',
    )

    if (billingReturn) {
      setShowBilling(Boolean(billingWorkspace))
    }
    setScreen(initialScreen === 'accept-invite' && token ? 'accept-invite' : 'login')
  }

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const signedIn = await run(async () => {
      await authApi.login({
        email: String(data.get('email')),
        password: String(data.get('password')),
      })
      await completeSignIn()
    })
    if (signedIn !== null) setNotice(null)
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const created = await run(async () => {
      const registered = await authApi.register({
        fullName: String(data.get('fullName')),
        email: String(data.get('email')),
        password: String(data.get('password')),
      })
      setPendingEmail(registered.email)
      setScreen('verify-pending')
    }, 'Account created. Verify your email before signing in.')
    void created
  }

  async function handleVerifyLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = await run(() => authApi.verifyEmail(token), 'Email verified. You can now sign in.')
    if (result) setScreen('login')
  }

  async function handleForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email'))
    const result = await run(() => authApi.requestPasswordReset(email), 'If the account exists, a reset link has been sent.')
    if (result) setPendingEmail(email)
  }

  async function handleResendVerification() {
    if (!pendingEmail) return
    await run(
      () => authApi.resendVerification(pendingEmail),
      'If the account exists and is not verified, a new verification email was sent.',
    )
  }

  async function handleResendVerificationEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email')).trim()
    const result = await run(
      () => authApi.resendVerification(email),
      'If this account exists and is not verified, a new verification email was sent.',
    )
    if (result) {
      setPendingEmail(email)
      setScreen('verify-pending')
    }
  }

  async function handleReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const password = String(data.get('password'))
    if (password !== String(data.get('confirmPassword'))) {
      setNotice({ kind: 'error', message: 'Passwords do not match.' })
      return
    }
    const result = await run(() => authApi.resetPassword(token, password), 'Password updated. Sign in with your new password.')
    if (result) setScreen('login')
  }

  async function handleCreateWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name')).trim()
    const providedSlug = String(data.get('slug')).trim()
    const slug = providedSlug || slugify(name)
    const created = await run(
      () => workspacesApi.create({ name, slug }),
      'Workspace created. Your account is its Owner.',
    )
    if (created) {
      const items = await workspacesApi.list()
      setWorkspaces(items)
      setSelectedId(created.id)
      form.reset()
    }
  }

  async function handleUpdateWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedWorkspace) return
    const data = new FormData(event.currentTarget)
    const updated = await run(
      () => workspacesApi.update(selectedWorkspace.id, {
        name: String(data.get('name')).trim(),
        slug: String(data.get('slug')).trim(),
      }),
      'Workspace details saved.',
    )
    if (updated) setWorkspaces(await workspacesApi.list())
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedWorkspace) return
    const form = event.currentTarget
    const data = new FormData(form)
    const result = await run(
      () => workspacesApi.invite(selectedWorkspace.id, {
        email: String(data.get('email')),
        role: String(data.get('role')) as Exclude<WorkspaceRole, 'OWNER'>,
      }),
      'Invitation created. The user must verify the invited email before accepting.',
    )
    if (result) {
      form.reset()
      if ('token' in result && typeof result.token === 'string') {
        setNotice({
          kind: 'success',
          message: `Mock invitation link: ${window.location.origin}/accept-invitation?token=${result.token}`,
        })
      }
    }
  }

  async function handleAcceptInvitation() {
    if (!token) {
      setNotice({ kind: 'error', message: 'The invitation link does not contain a token.' })
      return
    }
    const accepted = await run(() => workspacesApi.acceptInvitation(token), 'Invitation accepted.')
    if (accepted) {
      const items = await workspacesApi.list()
      setWorkspaces(items)
      setSelectedId(accepted.workspaceId)
      setScreen('login')
    }
  }

  async function selectWorkspace(id: string) {
    setMembers([])
    setSelectedId(id)
    setNotice(null)
  }

  async function handleRemoveMember(member: WorkspaceMember) {
    if (!selectedWorkspace || !window.confirm(`Remove ${member.fullName} from this Workspace?`)) return
    const result = await run(
      () => workspacesApi.removeMember(selectedWorkspace.id, member.id),
      `${member.fullName} was removed.`,
    )
    if (result) setMembers(await workspacesApi.members(selectedWorkspace.id))
  }

  async function handleRoleChange(member: WorkspaceMember, role: 'ADMIN' | 'MEMBER') {
    if (!selectedWorkspace) return
    const result = await run(
      () => workspacesApi.changeRole(selectedWorkspace.id, member.id, role),
      `${member.fullName}'s role was updated.`,
    )
    if (result) setMembers(await workspacesApi.members(selectedWorkspace.id))
  }

  async function handleTransferOwnership(userId: string) {
    if (!selectedWorkspace || !userId) return
    const target = members.find((member) => member.id === userId)
    if (!target || !window.confirm(`Transfer ownership to ${target.fullName}? You will become an Admin.`)) return
    const transferred = await run(
      () => workspacesApi.transferOwnership(selectedWorkspace.id, userId),
      'Workspace ownership transferred.',
    )
    if (transferred) {
      setWorkspaces(await workspacesApi.list())
      setMembers(await workspacesApi.members(selectedWorkspace.id))
    }
  }

  async function handleDeleteWorkspace() {
    if (!selectedWorkspace) return
    const confirmation = window.prompt(`To permanently delete this Workspace, type "${selectedWorkspace.slug}".`)
    if (confirmation === null) return
    const deleted = await run(
      () => workspacesApi.delete(selectedWorkspace.id, confirmation),
      'Workspace deleted.',
    )
    if (deleted) {
      const items = await workspacesApi.list()
      setWorkspaces(items)
      setSelectedId(items[0]?.id ?? '')
    }
  }

  async function handleLeaveWorkspace() {
    if (!selectedWorkspace || !window.confirm(`Leave ${selectedWorkspace.name}?`)) return
    const left = await run(
      () => workspacesApi.leave(selectedWorkspace.id),
      'You left the Workspace.',
    )
    if (left) {
      const items = await workspacesApi.list()
      setWorkspaces(items)
      setSelectedId(items[0]?.id ?? '')
    }
  }

  async function handleProfileUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const updated = await run(
      () => authApi.updateProfile(String(data.get('fullName'))),
      'Profile updated.',
    )
    if (updated) setUser(updated)
  }

  function dismissBillingReturn() {
    setBillingReturn(null)

    const url = new URL(window.location.href)

    if (
      ['success', 'cancel', 'portal'].includes(
        url.searchParams.get('billing') ?? '',
      )
    ) {
      url.searchParams.delete('billing')
      url.searchParams.delete('workspaceId')

      window.history.replaceState(
        window.history.state,
        '',
        url.toString(),
      )
    }
  }

  async function handleLogout() {
    const loggedOut = await run(async () => {
      await authApi.logout()

      setUser(null)
      setWorkspaces([])
      setMembers([])
      setSelectedId('')
      setScreen('login')
      setShowTasks(false)
      setShowBilling(false)
      dismissBillingReturn()
    })
    void loggedOut
  }

  if (loading) {
    return <main className="loading-screen" aria-live="polite">Loading your account…</main>
  }

  if (restoreError) {
    return (
      <main className="loading-screen">
        <div role="alert">
          <h2>Unable to restore your session</h2>
          <p>{restoreError}</p>
          <button
            className="button"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  if (!user) {
    return (
      <AuthPage
        screen={screen}
        setScreen={setScreen}
        token={token}
        setToken={setToken}
        pendingEmail={pendingEmail}
        notice={notice}
        busy={busy}
        onSignIn={handleSignIn}
        onRegister={handleRegister}
        onVerifyLink={handleVerifyLink}
        onForgot={handleForgot}
        onReset={handleReset}
        onMockVerify={async () => {
          const verified = await run(() => authApi.simulateVerification(pendingEmail), 'Email verified. You can now sign in.')
          if (verified) setScreen('login')
        }}
        onResendVerification={handleResendVerification}
        onResendVerificationEmail={handleResendVerificationEmail}
        onMockReset={async () => {
          const resetToken = await run(() => authApi.simulatePasswordReset(pendingEmail))
          if (resetToken) {
            setToken(resetToken)
            setScreen('reset-link')
          }
        }}
        onClearNotice={() => setNotice(null)}
      />
    )
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Taskflow home">
          <span className="brand-mark">T</span>
          <span>taskflow</span>
        </a>
        <div className="topbar-user">
          <span className="avatar">{initials(user.fullName)}</span>
          <span className="user-email">{user.email}</span>
          <button className="button button-quiet" onClick={handleLogout} disabled={busy}>Sign out</button>
        </div>
      </header>

      <div className="workspace-layout">
        <aside className="sidebar">
          <div className="sidebar-heading">WORKSPACES</div>
          {selectedWorkspace && (
            <button className="sidebar-create" onClick={() => {
              setShowBilling(false)
              setShowTasks(!showTasks)
            }}>
              {showTasks ? 'Cài đặt Workspace' : 'Công việc'}
            </button>
          )}
          {selectedWorkspace && (
            <button
              className="sidebar-create"
              aria-pressed={showBilling}
              onClick={() => {
                setShowTasks(false)
                setShowBilling((value) => !value)
              }}
            >
              {showBilling ? 'Cài đặt Workspace' : 'Billing & Plans'}
            </button>
          )}
          <div className="workspace-switcher">
            {workspaces.map((workspace) => (
              <button
                className={`workspace-choice ${workspace.id === selectedId ? 'active' : ''}`}
                key={workspace.id}
                onClick={() => void selectWorkspace(workspace.id)}
              >
                <span className="workspace-icon">{workspace.name.slice(0, 1).toUpperCase()}</span>
                <span className="workspace-choice-text">
                  <strong>{workspace.name}</strong>
                  <small>{workspace.role.toLowerCase()}</small>
                </span>
              </button>
            ))}
          </div>
          <button className="sidebar-create" onClick={() => {
            setShowTasks(false)
            setShowBilling(false)
            requestAnimationFrame(() => document.getElementById('new-workspace-name')?.focus())
          }}>
            <span>＋</span> Create workspace
          </button>
          <div className="sidebar-footer">
            <div className="plan-chip"><span className="online-dot" /> Workspace</div>
            <p>Workspace data is private to its members.</p>
          </div>
        </aside>

        {showBilling && selectedWorkspace ? (
          <BillingPage
            key={`${user.id}:${selectedWorkspace.id}:${selectedWorkspace.role}`}
            workspace={selectedWorkspace}
            checkoutResult={
              billingReturn?.workspaceId === selectedWorkspace.id &&
              selectedWorkspace.role === 'OWNER'
                ? billingReturn.result
                : null
            }
            onDismissCheckoutResult={dismissBillingReturn}
          />
        ) : showTasks && selectedWorkspace ? (
          isMockMode ? <TaskBoard /> : <WorkspaceTasks key={selectedWorkspace.id} workspace={selectedWorkspace} members={members} userId={user.id} />
        ) : <section className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">ACCOUNT & WORKSPACE</div>
              <h1>Workspace settings</h1>
              <p>Manage your profile, people, and access in one place.</p>
            </div>
            <span className="secure-badge"><span aria-hidden="true">✓</span> Protected workspace</span>
          </div>

          {notice && <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />}

          <section className="panel profile-panel">
            <div className="panel-heading">
              <div>
                <h2>Your profile</h2>
                <p>Only you can view and update your personal details.</p>
              </div>
              <span className="verified-pill">{user.isVerified ? 'Email verified' : 'Unverified'}</span>
            </div>
            <form className="profile-form" onSubmit={handleProfileUpdate}>
              <label>
                Full name
                <input name="fullName" defaultValue={user.fullName} required maxLength={255} />
              </label>
              <label>
                Email address
                <input value={user.email} disabled />
              </label>
              <button className="button button-primary" disabled={busy}>Save profile</button>
            </form>
          </section>

          <section className="panel workspace-panel">
            <div className="panel-heading">
              <div>
                <h2>Workspaces</h2>
                <p>Switch between the teams and projects you belong to.</p>
              </div>
              <span className="count-pill">{workspaces.length} total</span>
            </div>
            {selectedWorkspace ? (
              <div className="workspace-detail">
                <div className="selected-workspace-heading">
                  <div className="workspace-icon large">{selectedWorkspace.name.slice(0, 1).toUpperCase()}</div>
                  <div>
                    <h3>{selectedWorkspace.name}</h3>
                    <p>/{selectedWorkspace.slug} · {selectedWorkspace.role.toLowerCase()}</p>
                  </div>
                  <span className="role-pill">{selectedRole}</span>
                </div>
                {['OWNER', 'ADMIN'].includes(selectedWorkspace.role) && (
                  <form className="workspace-form" key={selectedWorkspace.id} onSubmit={handleUpdateWorkspace}>
                    <label>
                      Workspace name
                      <input name="name" defaultValue={selectedWorkspace.name} required maxLength={255} />
                    </label>
                    <label>
                      Workspace slug
                      <input name="slug" defaultValue={selectedWorkspace.slug} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={160} />
                    </label>
                    <button className="button button-outline" disabled={busy}>Save changes</button>
                  </form>
                )}
              </div>
            ) : (
              <div className="empty-state"><span>◫</span><strong>No workspaces yet</strong><p>Create a workspace to start collaborating.</p></div>
            )}

            <div className="create-workspace-block">
              <h3>Create a workspace</h3>
              <p>You’ll become the Owner and receive the Free plan.</p>
              <form className="create-workspace-form" onSubmit={handleCreateWorkspace}>
                <label className="sr-only" htmlFor="new-workspace-name">Workspace name</label>
                <input id="new-workspace-name" name="name" placeholder="e.g. Product team" required maxLength={255} />
                <label className="sr-only" htmlFor="new-workspace-slug">Workspace slug</label>
                <input id="new-workspace-slug" name="slug" placeholder="workspace-slug (optional)" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={160} />
                <button className="button button-primary" disabled={busy}>Create workspace</button>
              </form>
            </div>
          </section>

          {selectedWorkspace && (
            <section className="panel members-panel">
              <div className="panel-heading">
                <div>
                  <h2>People</h2>
                  <p>Workspace roles control what each member can manage.</p>
                </div>
                <span className="count-pill">{members.length} members</span>
              </div>
              {['OWNER', 'ADMIN'].includes(selectedWorkspace.role) && (
                <form className="invite-form" onSubmit={handleInvite}>
                  <div>
                    <label className="sr-only" htmlFor="invite-email">Invite by email</label>
                    <input id="invite-email" name="email" type="email" placeholder="name@company.com" required maxLength={255} />
                  </div>
                  <label className="sr-only" htmlFor="invite-role">Invite role</label>
                  <select id="invite-role" name="role" defaultValue="MEMBER">
                    {selectedWorkspace.role === 'OWNER' && <option value="ADMIN">Admin</option>}
                    <option value="MEMBER">Member</option>
                  </select>
                  <button className="button button-primary" disabled={busy}>＋ Invite member</button>
                </form>
              )}
              <div className="member-list">
                <div className="member-list-header"><span>MEMBER</span><span>ROLE</span><span>JOINED</span><span /></div>
                {members.map((member) => (
                  <div className="member-row" key={member.id}>
                    <div className="member-identity">
                      <span className={`avatar ${member.role === 'OWNER' ? 'avatar-owner' : ''}`}>{initials(member.fullName)}</span>
                      <span><strong>{member.fullName}</strong><small>{member.email}</small></span>
                    </div>
                    <div>
                      {['OWNER', 'ADMIN'].includes(selectedWorkspace.role) && member.role !== 'OWNER' && (selectedWorkspace.role === 'OWNER' || member.role !== 'ADMIN') ? (
                        <select
                          className="role-select"
                          aria-label={`Role for ${member.fullName}`}
                          value={member.role}
                          onChange={(event) => void handleRoleChange(member, event.target.value as 'ADMIN' | 'MEMBER')}
                          disabled={busy}
                        >
                          {selectedWorkspace.role === 'OWNER' && <option value="ADMIN">Admin</option>}
                          <option value="MEMBER">Member</option>
                        </select>
                      ) : <span className={`role-pill role-${member.role.toLowerCase()}`}>{member.role}</span>}
                    </div>
                    <span className="joined-date">{new Date(member.joinedAt).toLocaleDateString()}</span>
                    <div className="member-actions">
                      {selectedWorkspace.role === 'OWNER' && member.role !== 'OWNER' && (
                        <button className="icon-button" title={`Transfer ownership to ${member.fullName}`} aria-label={`Transfer ownership to ${member.fullName}`} onClick={() => void handleTransferOwnership(member.id)}>↗</button>
                      )}
                      {['OWNER', 'ADMIN'].includes(selectedWorkspace.role) && member.role !== 'OWNER' && (
                        <button className="icon-button danger-action" title={`Remove ${member.fullName}`} aria-label={`Remove ${member.fullName}`} onClick={() => void handleRemoveMember(member)}>×</button>
                      )}
                    </div>
                  </div>
                ))}
                {members.length === 0 && <div className="empty-members">No members found.</div>}
              </div>
              <div className="workspace-danger-zone">
                {selectedWorkspace.role === 'OWNER'
                  ? <button className="text-danger" onClick={() => void handleDeleteWorkspace()}>Delete workspace</button>
                  : <button className="text-danger" onClick={() => void handleLeaveWorkspace()}>Leave workspace</button>}
                <span>Destructive actions require confirmation and are enforced by the API.</span>
              </div>
            </section>
          )}

          {screen === 'accept-invite' && token && (
            <section className="panel invitation-panel">
              <div>
                <h2>Workspace invitation</h2>
                <p>Accept this invitation using the account whose verified email was invited.</p>
              </div>
              <button className="button button-primary" onClick={() => void handleAcceptInvitation()} disabled={busy}>Accept invitation</button>
            </section>
          )}

          <footer className="page-footer">
            <span>Taskflow · Secure collaboration for every team</span>
            <span>{isMockMode ? 'Demo data is stored in this browser' : 'Connected to your workspace API'}</span>
          </footer>
        </section>}
      </div>
    </main>
  )
}

type AuthPageProps = {
  screen: AuthScreen
  setScreen: (screen: AuthScreen) => void
  token: string
  setToken: (token: string) => void
  pendingEmail: string
  notice: Notice | null
  busy: boolean
  onSignIn: (event: FormEvent<HTMLFormElement>) => void
  onRegister: (event: FormEvent<HTMLFormElement>) => void
  onVerifyLink: (event: FormEvent<HTMLFormElement>) => void
  onForgot: (event: FormEvent<HTMLFormElement>) => void
  onReset: (event: FormEvent<HTMLFormElement>) => void
  onMockVerify: () => void
  onResendVerification: () => void
  onResendVerificationEmail: (event: FormEvent<HTMLFormElement>) => void
  onMockReset: () => void
  onClearNotice: () => void
}

// BR01-BR07: register, sign in/out, verify email, and recover a password.
function AuthPage(props: AuthPageProps) {
  const {
    screen, setScreen, token, setToken, pendingEmail, notice, busy,
    onSignIn, onRegister, onVerifyLink, onForgot, onReset,
    onMockVerify, onMockReset, onClearNotice,
    onResendVerification, onResendVerificationEmail,
  } = props
  const title = screen === 'register' ? 'Create your account'
    : screen === 'forgot' ? 'Reset your password'
      : screen === 'verify-link' ? 'Verify your email'
        : screen === 'reset-link' ? 'Choose a new password'
          : screen === 'resend-verification' ? 'Resend verification email'
          : screen === 'accept-invite' ? 'Accept your invitation'
            : screen === 'verify-pending' ? 'Check your inbox'
              : 'Welcome back'

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <a className="brand brand-light" href="/">
          <span className="brand-mark">T</span><span>taskflow</span>
        </a>
        <div className="auth-promo">
          <span className="promo-kicker">A CLEARER WAY TO WORK</span>
          <h1>Bring your team’s work into focus.</h1>
          <p>Plan projects, organize tasks, and make progress together — all in one workspace.</p>
          <div className="promo-card">
            <div className="promo-card-top"><span className="promo-dot" /><span>Product launch</span><span className="promo-menu">•••</span></div>
            <div className="progress-label"><span>Weekly progress</span><strong>72%</strong></div>
            <div className="progress-track"><span /></div>
            <div className="promo-people"><span className="avatar">AL</span><span className="avatar avatar-purple">MK</span><span className="avatar avatar-orange">JD</span><small>+ 4 working together</small></div>
          </div>
        </div>
        <div className="auth-legal">Thoughtful work starts with a little more clarity.</div>
      </section>
      <section className="auth-main">
        <div className="auth-card">
          <div className="mobile-brand"><span className="brand-mark">T</span> taskflow</div>
          <div className="auth-heading">
            <div className="eyebrow">{screen === 'register' ? 'GET STARTED' : 'YOUR WORKSPACE AWAITS'}</div>
            <h2>{title}</h2>
            <p>{authSubtitle(screen, pendingEmail)}</p>
          </div>
          {notice && <NoticeBanner notice={notice} onDismiss={onClearNotice} />}

          {screen === 'login' && (
            <form className="auth-form" onSubmit={onSignIn}>
              <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@company.com" /></label>
              <label>Password<span className="field-note"><button type="button" className="link-button" onClick={() => setScreen('forgot')}>Forgot password?</button></span><input name="password" type="password" autoComplete="current-password" required minLength={8} placeholder="At least 8 characters" /></label>
              {isMockMode && <div className="demo-hint"><strong>Demo account</strong><span>owner@example.com · any password (8+ characters)</span></div>}
              <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span>→</span></button>
              <div className="auth-switch">New to Taskflow? <button type="button" className="link-button" onClick={() => setScreen('register')}>Create an account</button></div>
              <div className="auth-switch"><button type="button" className="link-button" onClick={() => setScreen('resend-verification')}>Resend verification email</button></div>
            </form>
          )}

          {screen === 'register' && (
            <form className="auth-form" onSubmit={onRegister}>
              <label>Full name<input name="fullName" autoComplete="name" required maxLength={255} placeholder="Your name" /></label>
              <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={255} placeholder="you@company.com" /></label>
              <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="At least 8 characters" /></label>
              <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Creating account…' : 'Create account'} <span>→</span></button>
              <div className="auth-switch">Already have an account? <button type="button" className="link-button" onClick={() => setScreen('login')}>Sign in</button></div>
            </form>
          )}

          {screen === 'forgot' && (
            <form className="auth-form" onSubmit={onForgot}>
              <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@company.com" /></label>
              <button className="button button-primary button-wide" disabled={busy}>Send reset link <span>→</span></button>
              {isMockMode && pendingEmail && <button type="button" className="button button-outline button-wide" onClick={onMockReset}>Simulate opening reset email</button>}
              <div className="auth-switch"><button type="button" className="link-button" onClick={() => setScreen('login')}>← Back to sign in</button></div>
            </form>
          )}

          {screen === 'verify-pending' && (
            <div className="auth-actions">
              <div className="mail-illustration">✉</div>
              <p>We sent a verification link to <strong>{pendingEmail}</strong>. Verify your address before signing in or joining a workspace.</p>
              {isMockMode
                ? <button className="button button-primary button-wide" onClick={onMockVerify}>Simulate email verification</button>
                : (
                  <form className="auth-form" onSubmit={onVerifyLink}>
                    <TokenEntry token={token} setToken={setToken} label="Paste verification token from the email link" />
                    <button className="button button-primary button-wide" disabled={busy}>Verify email</button>
                  </form>
                )}

              {!isMockMode && (
                <button
                  type="button"
                  className="button button-outline button-wide"
                  onClick={onResendVerification}
                  disabled={busy}
                >
                  Send verification email again
                </button>
              )}
              <button type="button" className="link-button" onClick={() => setScreen('login')}>Back to sign in</button>
            </div>
          )}

          {screen === 'resend-verification' && (
            <form className="auth-form" onSubmit={onResendVerificationEmail}>
              <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={255} placeholder="you@company.com" /></label>
              <button className="button button-primary button-wide" disabled={busy}>Send verification email <span>→</span></button>
              <div className="auth-switch"><button type="button" className="link-button" onClick={() => setScreen('login')}>← Back to sign in</button></div>
            </form>
          )}

          {screen === 'verify-link' && (
            <form className="auth-form" onSubmit={onVerifyLink}>
              <label>Verification token<input value={token} onChange={(event) => setToken(event.target.value)} required minLength={32} /></label>
              <button className="button button-primary button-wide" disabled={busy}>Verify email <span>→</span></button>
            </form>
          )}

          {screen === 'reset-link' && (
            <form className="auth-form" onSubmit={onReset}>
              <label>Reset token<input value={token} onChange={(event) => setToken(event.target.value)} required minLength={32} /></label>
              <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
              <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
              <button className="button button-primary button-wide" disabled={busy}>Update password <span>→</span></button>
            </form>
          )}

          {screen === 'accept-invite' && (
            <div className="auth-actions">
              <label>Invitation token<input value={token} onChange={(event) => setToken(event.target.value)} required minLength={32} /></label>
              <p>Sign in with the verified email address that received this invitation.</p>
              <button className="button button-primary button-wide" onClick={() => setScreen('login')}>Sign in to accept</button>
              <button className="link-button" onClick={() => setScreen('register')}>Create an account</button>
            </div>
          )}
        </div>
        <footer className="auth-footer"><span>© 2026 Taskflow</span><span>Secure by design <i>·</i> Built for teams</span></footer>
      </section>
    </main>
  )
}

function TokenEntry({ token, setToken, label }: { token: string; setToken: (token: string) => void; label: string }) {
  return (
    <label className="token-entry">{label}
      <input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste token here" minLength={32} />
    </label>
  )
}

function NoticeBanner({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return (
    <div className={`notice notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span>{notice.kind === 'success' ? '✓' : '!'}</span>
      <p>{notice.message}</p>
      <button aria-label="Dismiss message" onClick={onDismiss}>×</button>
    </div>
  )
}

function authSubtitle(screen: AuthScreen, email: string) {
  if (screen === 'register') return 'Create an account to organize work with your team.'
  if (screen === 'forgot') return 'Enter the email linked to your account and we’ll send a reset link.'
  if (screen === 'verify-link' || screen === 'verify-pending') return 'One quick step to secure your account and unlock your workspace.'
  if (screen === 'reset-link') return 'Choose a strong password you have not used before.'
  if (screen === 'resend-verification') return 'Enter the email address of your unverified account to receive a fresh verification link.'
  if (screen === 'accept-invite') return `You’re invited${email ? ` at ${email}` : ''}. Sign in to continue.`
  return 'Sign in to pick up where you left off.'
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('')
}

function slugify(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-+$/g, '')
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export default App
