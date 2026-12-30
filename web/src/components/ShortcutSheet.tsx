import { MOD_KEY } from '../lib/platform'
import { Dialog } from './Dialog'
import styles from './ShortcutSheet.module.css'

const GROUPS: { title: string; rows: [keys: string[], action: string][] }[] = [
  {
    title: 'Anywhere',
    rows: [
      [[MOD_KEY, 'K'], 'Open the command palette'],
      [['?'], 'Show this sheet'],
      [['Esc'], 'Go back or close'],
    ],
  },
  {
    title: 'Tables',
    rows: [
      [['j'], 'Move the row cursor down'],
      [['k'], 'Move the row cursor up'],
      [['Enter'], 'Open the row under the cursor'],
      [['/'], 'Focus the filter box'],
    ],
  },
  {
    title: 'Runs',
    rows: [
      [['x'], 'Select or deselect the run under the cursor'],
      [['c'], 'Compare the two selected runs'],
    ],
  },
  {
    title: 'Case detail',
    rows: [
      [['['], 'Previous failing or regressed case'],
      [[']'], 'Next failing or regressed case'],
    ],
  },
]

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Keyboard shortcuts">
      <div className={styles.header}>
        <h2>Keyboard shortcuts</h2>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className={styles.scroll}>
        <table className={styles.sheet}>
          {GROUPS.map((group) => (
            <tbody key={group.title}>
              <tr>
                <th colSpan={2} scope="rowgroup">
                  {group.title}
                </th>
              </tr>
              {group.rows.map(([keys, action]) => (
                <tr key={action}>
                  <td className={styles.keys}>
                    {keys.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </td>
                  <td>{action}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Dialog>
  )
}
