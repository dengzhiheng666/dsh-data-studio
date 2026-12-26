/**
 * Build the row-identity part of a Data Studio cell reference.
 *
 * Primary keys are preferred; a declared single-column unique constraint is
 * next. Tables without either (for example the bundled insurance_sales demo)
 * must fall back to matching every captured row value, which is explicitly
 * marked unsafe because more than one row can share those values.
 */
export function buildCellIdentity(columns, values, tableColumns) {
  const columnNames = (Array.isArray(columns) ? columns : []).map(String)
  const rowValues = Array.isArray(values) ? values : []
  const metadata = Array.isArray(tableColumns) ? tableColumns : []
  const valueFor = (name) => {
    const index = columnNames.indexOf(name)
    return index >= 0 ? rowValues[index] : undefined
  }
  const present = (names) => names.every((name) => columnNames.includes(name))
  const primaryKey = metadata.filter((column) => column?.pk === true).map((column) => String(column.name))
  if (primaryKey.length && present(primaryKey)) {
    const valuesByKey = primaryKey.map(valueFor)
    return { strategy: 'primary_key', safe: true, columns: primaryKey, values: valuesByKey }
  }
  const unique = metadata.filter((column) => column?.unique === true && column?.pk !== true).map((column) => String(column.name))
  const uniqueColumn = unique.find((name) => present([name]) && valueFor(name) !== null && valueFor(name) !== undefined)
  if (uniqueColumn) {
    return { strategy: 'unique', safe: true, columns: [uniqueColumn], values: [valueFor(uniqueColumn)] }
  }
  return {
    strategy: 'all_columns',
    safe: false,
    columns: columnNames,
    values: rowValues,
    warning: 'No primary key or unique column is declared. Matching all captured row values may update more than one row.',
  }
}

export default { buildCellIdentity }
