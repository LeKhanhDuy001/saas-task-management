type Props = {
  title: string
  used: number | null
  limit: number
  unit?: string
}

export function UsageCard({
  title,
  used,
  limit,
  unit = '',
}: Props) {
  const percentage =
    used !== null && limit > 0
      ? Math.round((used / limit) * 100)
      : null

  const progress =
    percentage === null
      ? 0
      : Math.min(100, Math.max(0, percentage))

  const reached =
    used !== null && used >= limit

  return (
    <article className="billing-usage-card">
      <span className="billing-muted">
        {title}
      </span>

      <h2>
        {used === null
          ? `${limit}${unit}`
          : `${used} / ${limit}${unit}`}
      </h2>

      {percentage !== null && (
        <progress
          className="billing-progress"
          max={100}
          value={progress}
          aria-label={`${title} usage`}
        />
      )}

      <p className="billing-muted">
        {used === null
          ? 'Usage not measured'
          : reached
            ? 'Limit reached'
            : percentage === null
              ? 'Usage available'
              : `${percentage}% used`}
      </p>
    </article>
  )
}
