import { useEffect, useState } from 'react'
import { billingApi } from '../api/billing.api'
import type { BillingDashboard } from '../types/billing.types'

type DashboardState =
  | { status: 'loading' }
  | { status: 'success'; data: BillingDashboard }
  | { status: 'error'; message: string }

export function useBillingDashboard(workspaceId: string) {
  const [state, setState] = useState<DashboardState>({
    status: 'loading',
  })

  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true

    billingApi.getDashboard(workspaceId)
      .then((data) => {
        if (active) {
          setState({
            status: 'success',
            data,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: 'error',
            message:
              error instanceof Error
                ? error.message
                : 'Unable to load billing dashboard.',
          })
        }
      })

    return () => {
      active = false
    }
  }, [workspaceId, reload])

  function refresh() {
    setState({ status: 'loading' })
    setReload((value) => value + 1)
  }

  return {
    state,
    refresh,
  }
}
