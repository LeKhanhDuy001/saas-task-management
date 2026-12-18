type Props = {
  status: string
}

export function BillingStatusBadge({ status }: Props) {
  const normalized = status.toLowerCase()

  const variant =
    ['active', 'paid', 'trialing'].includes(normalized)
      ? 'success'
      : ['past_due', 'open', 'pending'].includes(normalized)
        ? 'warning'
        : ['canceled', 'unpaid', 'failed'].includes(normalized)
          ? 'danger'
          : 'neutral'

  return (
    <span className={`billing-badge billing-badge-${variant}`}>
      {normalized.replaceAll('_', ' ')}
    </span>
  )
}
