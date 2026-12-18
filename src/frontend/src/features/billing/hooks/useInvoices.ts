import { useEffect, useState } from 'react'
import { billingApi } from '../api/billing.api'
import type { InvoiceListResponse } from '../types/billing.types'

type InvoiceState =
  | { status: 'loading' }
  | { status: 'success'; data: InvoiceListResponse }
  | { status: 'error'; message: string }

export function useInvoices(workspaceId: string) {
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [reload, setReload] = useState(0)

  const [state, setState] = useState<InvoiceState>({
    status: 'loading',
  })

  useEffect(() => {
    let active = true

    billingApi.getInvoices(workspaceId, page, limit)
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
                : 'Unable to load invoices.',
          })
        }
      })

    return () => {
      active = false
    }
  }, [workspaceId, page, limit, reload])

  function changePage(nextPage: number) {
    if (nextPage < 1 || nextPage === page) return

    setState({ status: 'loading' })
    setPage(nextPage)
  }

  function changeLimit(nextLimit: number) {
    if (
      nextLimit === limit ||
      ![1, 5, 10, 20, 50].includes(nextLimit)
    ) {
      return
    }

    setState({ status: 'loading' })
    setPage(1)
    setLimit(nextLimit)
  }

  function refresh() {
    setState({ status: 'loading' })
    setReload((value) => value + 1)
  }

  return {
    state,
    page,
    limit,
    changePage,
    changeLimit,
    refresh,
  }
}
