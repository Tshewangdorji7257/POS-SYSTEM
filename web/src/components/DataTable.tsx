import type { ReactNode } from 'react';

// From js/api.js:89:
//   <div class="table-wrap"><table><thead><tr>{heads}</tr></thead><tbody>{rows}</tbody></table></div>
//   heads starting with "#" become <th class="num">, with the # stripped from the label.
export interface Column {
  header: string; // keep "#" prefix to mark numeric alignment, exactly like vanilla
}

export interface DataTableProps {
  columns: Column[];
  empty?: ReactNode;
  id?: string;
  children?: ReactNode; // rows as <tr> elements
  rowCount?: number;    // used for no-match row placement; defaults to children count
}

export function DataTable({ columns, empty = 'Nothing to show yet.', id, children, rowCount }: DataTableProps) {
  const rowsArray = Array.isArray(children) ? children : children ? [children] : [];
  const count = typeof rowCount === 'number' ? rowCount : rowsArray.length;

  return (
    <div className="table-wrap" {...(id ? { id } : {})}>
      <table>
        <thead>
          <tr>
            {columns.map((c, i) => {
              const num = c.header.startsWith('#');
              return num
                ? <th key={i} className="num">{c.header.slice(1)}</th>
                : <th key={i}>{c.header}</th>;
            })}
          </tr>
        </thead>
        <tbody>
          {count ? children : (
            <tr><td colSpan={columns.length} className="empty-state">{empty}</td></tr>
          )}
          {count && id ? (
            <tr className="no-match" style={{ display: 'none' }}>
              <td colSpan={columns.length} className="empty-state">Nothing matches your search.</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
