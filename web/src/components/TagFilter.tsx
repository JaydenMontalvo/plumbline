interface TagFilterProps {
  tags: string[]
  value: string
  onChange: (tag: string) => void
}

export function TagFilter({ tags, value, onChange }: TagFilterProps) {
  return (
    <select className="field" aria-label="Filter by tag" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">All tags</option>
      {tags.map((tag) => (
        <option key={tag} value={tag}>
          {tag}
        </option>
      ))}
    </select>
  )
}
