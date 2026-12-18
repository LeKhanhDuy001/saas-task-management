export type CheckoutResult =
  | 'success'
  | 'cancel'
  | 'portal'

type Props = {
  result: CheckoutResult
  onDismiss: () => void
}

const messages = {
  success: {
    title: 'Returned from Stripe Checkout',
    message:
      'Check your effective plan and refresh the billing overview to see whether payment has been verified.',
    variant: 'success',
  },

  cancel: {
    title: 'Checkout canceled',
    message:
      'Check your current plan before starting another checkout session.',
    variant: 'cancel',
  },

  portal: {
    title: 'Returned from Stripe Customer Portal',
    message:
      'Refresh the billing overview to see the latest subscription status. Changes are applied after backend verification.',
    variant: 'portal',
  },
} as const

export function CheckoutReturnNotice({
  result,
  onDismiss,
}: Props) {
  const notice = messages[result]

  return (
    <section
      className={`billing-checkout-notice billing-checkout-${notice.variant}`}
      role="status"
    >
      <div>
        <h2>{notice.title}</h2>
        <p>{notice.message}</p>
      </div>

      <button
        type="button"
        className="button billing-secondary-button"
        onClick={onDismiss}
      >
        Dismiss
      </button>
    </section>
  )
}
