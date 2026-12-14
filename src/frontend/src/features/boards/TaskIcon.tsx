const paths = {
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  board: 'M4 4h16v16H4z M8 8v5 M12 8v8 M16 8v3',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 4v4 M16 4v4 M8 14h2 M14 14h2',
  chevron: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12 M18 6 6 18',
  folder: 'M3 7h7l2 2h9v11H3z M3 7V5h7l2 2',
  grip: 'M10 7h.01 M14 7h.01 M10 12h.01 M14 12h.01 M10 17h.01 M14 17h.01',
  list: 'M9 6h11 M9 12h11 M9 18h11 M4 6h.01 M4 12h.01 M4 18h.01',
  plus: 'M12 5v14 M5 12h14',
  search: 'M16 16l4 4 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  tasks: 'm3 7 2 2 4-4 M12 7h9 M3 14l2 2 4-4 M12 14h9 M12 20h9',
}

export function TaskIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      className="task-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
