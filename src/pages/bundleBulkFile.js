// Turns a bulk bundle file (CSV from Excel/Sheets, or JSON) into the
// { bundles: [...] } body that POST /api/admin/bundles/bulk/validate expects.
// The server does all real validation; this only reshapes the file.

export const CSV_COLUMNS = [
  'reference',
  'name',
  'priceExVat',
  'components',
  'slug',
  'description',
  'featuredImageUrl',
  'isFeatured',
  'displayOrder',
  'includedDecorationMethods',
  'includedLogoCount',
  'logoPosition',
  'freeDelivery',
  'freeGiftName',
  'freeGiftQuantity',
]

export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(','),
  'hivis-vest-50,50 Hi-Vis Vests with Free Logo,181.99,"AA91:50",,50 printed hi-vis vests with your logo,,no,0,print,1,Back,yes,,',
  'polo-tee-starter,Starter Polo & T-shirt Bundle,149.99,"UC101:10; GD005:10",,10 polos and 10 T-shirts,,no,1,print; embroidery,1,Left chest,yes,Free cap,1',
].join('\n')

export const JSON_TEMPLATE = JSON.stringify({
  bundles: [{
    reference: 'hivis-vest-50',
    name: '50 Hi-Vis Vests with Free Logo',
    priceExVat: 181.99,
    description: '50 printed hi-vis vests with your logo',
    includedDecorationMethods: ['print'],
    includedLogoCount: 1,
    logoPosition: 'Back',
    freeDelivery: true,
    components: [{ styleCode: 'AA91', quantity: 50 }],
  }],
}, null, 2)

// RFC 4180-style CSV: quoted fields, "" escapes, commas/newlines inside quotes.
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  const input = String(text || '').replace(/^﻿/, '')
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { field += '"'; i += 1 }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(cell => String(cell).trim() !== ''))
}

const YES = new Set(['yes', 'y', 'true', '1'])
const NO = new Set(['no', 'n', 'false', '0'])

function parseBool(value, column, line, errors) {
  const v = String(value).trim().toLowerCase()
  if (YES.has(v)) return true
  if (NO.has(v)) return false
  errors.push(`Row ${line}: ${column} must be yes or no`)
  return undefined
}

function parseNumber(value, column, line, errors) {
  const n = Number(String(value).trim().replace(/^£/, ''))
  if (!Number.isFinite(n)) { errors.push(`Row ${line}: ${column} must be a number`); return undefined }
  return n
}

// "UC101:10; GD005:5" (also accepts "UC101 x 10", "|" or newlines between items)
export function parseComponents(value, line, errors) {
  const parts = String(value || '').split(/[;|\n]+/).map(p => p.trim()).filter(Boolean)
  if (!parts.length) { errors.push(`Row ${line}: components is empty (use CODE:QTY; CODE:QTY)`); return [] }
  return parts.map(part => {
    const match = part.match(/^([A-Za-z0-9._/-]+)\s*(?::|x|×|\*)\s*(\d+)$/i)
    if (!match) { errors.push(`Row ${line}: cannot read product "${part}" (use CODE:QTY)`); return null }
    return { styleCode: match[1].toUpperCase(), quantity: Number(match[2]) }
  }).filter(Boolean)
}

export function bundlesFromCsv(text) {
  const rows = parseCsv(text)
  const errors = []
  if (rows.length < 2) return { bundles: [], errors: ['The file needs a header row and at least one bundle row'] }
  const header = rows[0].map(h => String(h).trim())
  const index = Object.fromEntries(header.map((h, i) => [h.toLowerCase(), i]))
  const missing = ['reference', 'name', 'priceexvat', 'components'].filter(c => !(c in index))
  if (missing.length) {
    return { bundles: [], errors: [`Missing column(s): ${missing.join(', ')}. Download the CSV template to see the expected columns.`] }
  }
  const unknown = header.filter(h => h && !CSV_COLUMNS.some(c => c.toLowerCase() === h.toLowerCase()))
  if (unknown.length) errors.push(`Unknown column(s) ignored: ${unknown.join(', ')}`)

  const bundles = rows.slice(1).map((row, i) => {
    const line = i + 2
    const cell = name => {
      const at = index[name.toLowerCase()]
      return at == null ? '' : String(row[at] ?? '').trim()
    }
    const bundle = {
      reference: cell('reference'),
      name: cell('name'),
      priceExVat: parseNumber(cell('priceExVat'), 'priceExVat', line, errors),
      components: parseComponents(cell('components'), line, errors),
    }
    if (cell('slug')) bundle.slug = cell('slug')
    if (cell('description')) bundle.description = cell('description')
    if (cell('featuredImageUrl')) bundle.featuredImageUrl = cell('featuredImageUrl')
    if (cell('isFeatured')) bundle.isFeatured = parseBool(cell('isFeatured'), 'isFeatured', line, errors)
    if (cell('displayOrder')) bundle.displayOrder = parseNumber(cell('displayOrder'), 'displayOrder', line, errors)
    if (cell('includedDecorationMethods')) {
      bundle.includedDecorationMethods = cell('includedDecorationMethods')
        .split(/[;|,\s]+/).map(m => m.trim().toLowerCase()).filter(Boolean)
    }
    if (cell('includedLogoCount')) bundle.includedLogoCount = parseNumber(cell('includedLogoCount'), 'includedLogoCount', line, errors)
    if (cell('logoPosition')) bundle.logoPosition = cell('logoPosition')
    if (cell('freeDelivery')) bundle.freeDelivery = parseBool(cell('freeDelivery'), 'freeDelivery', line, errors)
    if (cell('freeGiftName')) {
      bundle.freeGift = { name: cell('freeGiftName'), quantity: cell('freeGiftQuantity') ? Number(cell('freeGiftQuantity')) : 1 }
    }
    Object.keys(bundle).forEach(key => bundle[key] === undefined && delete bundle[key])
    return bundle
  })
  return { bundles, errors: errors.filter(e => !e.startsWith('Unknown column')), warnings: errors.filter(e => e.startsWith('Unknown column')) }
}

export function bundlesFromJson(text) {
  let data
  try { data = JSON.parse(text) } catch (error) { return { bundles: [], errors: [`Not valid JSON: ${error.message}`] } }
  const bundles = Array.isArray(data) ? data : data?.bundles
  if (!Array.isArray(bundles)) return { bundles: [], errors: ['JSON must be { "bundles": [ ... ] } or a list of bundles'] }
  return { bundles, errors: [] }
}

export function parseBulkFile(text, fileName = '') {
  const trimmed = String(text || '').trim()
  if (!trimmed) return { bundles: [], errors: ['The file is empty'] }
  const looksJson = /\.json$/i.test(fileName) || trimmed.startsWith('{') || trimmed.startsWith('[')
  return looksJson ? bundlesFromJson(trimmed) : bundlesFromCsv(trimmed)
}
