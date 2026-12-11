import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, Archive, CheckCircle2, ChevronLeft, ChevronRight, Download, Eye, EyeOff,
  FileUp, History, Layers, Loader2, Package, Plus, RefreshCw, Save, Search, Trash2, Upload, X,
} from 'lucide-react'
import Card from '../components/Card'
import { API_BASE } from '../config'
import { adminFetch } from '../adminAuth'
import { CSV_TEMPLATE, JSON_TEMPLATE, parseBulkFile } from './bundleBulkFile'

/* ── API ─────────────────────────────────────────────────────────── */

async function bundleApi(path = '', options = {}) {
  const response = await adminFetch(`${API_BASE}/api/admin/bundles${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.success === false) {
    const errors = Array.isArray(data.errors) && data.errors.length ? data.errors : [data.message || `Request failed (${response.status})`]
    const error = new Error(errors.join('\n'))
    error.errors = errors
    error.data = data
    error.status = response.status
    throw error
  }
  return data
}

const money = value => (value == null || value === '' ? '—' : `£${Number(value).toFixed(2)}`)
const when = value => (value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—')

const STATUS_STYLES = {
  active: 'bg-green-50 text-green-700 border-green-200',
  draft: 'bg-amber-50 text-amber-700 border-amber-200',
  archived: 'bg-gray-100 text-gray-500 border-gray-200',
}
const STATUS_LABELS = { active: 'Live', draft: 'Draft', archived: 'Archived' }

const PRICING_LABELS = {
  approved: 'Approved',
  unpriced: 'Unpriced',
  cost_review: 'Cost review',
  margin_review: 'Margin review',
  pending_customization_review: 'Customisation review',
}

const CATALOGUE_LABELS = {
  complete: 'All products found',
  missing_products: 'Missing products',
  pending: 'Not checked yet',
}

// Fields the server refuses to change while a bundle is live.
const LOCKED_WHEN_LIVE = new Set(['priceExVat', 'slug', 'includedDecorationMethods', 'includedLogoCount', 'logoPosition', 'freeDelivery', 'freeGift'])

function Badge({ className = '', children }) {
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${className}`}>{children}</span>
}

function ErrorBox({ errors, onClose }) {
  if (!errors || !errors.length) return null
  return (
    <div className="bg-red-50 border-l-4 border-red-400 p-4 mb-4 rounded">
      <div className="flex items-start gap-2">
        <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
        <ul className="text-sm text-red-700 space-y-1 flex-1">
          {errors.map((error, i) => <li key={i}>{error}</li>)}
        </ul>
        {onClose && <button onClick={onClose} className="text-red-400 hover:text-red-600"><X className="w-4 h-4" /></button>}
      </div>
    </div>
  )
}

function Notice({ message, onClose }) {
  if (!message) return null
  return (
    <div className="bg-green-50 border-l-4 border-green-400 p-4 mb-4 rounded flex items-center gap-2">
      <CheckCircle2 className="h-5 w-5 text-green-500" />
      <p className="text-sm text-green-800 flex-1">{message}</p>
      {onClose && <button onClick={onClose} className="text-green-500 hover:text-green-700"><X className="w-4 h-4" /></button>}
    </div>
  )
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[300] bg-black/40 flex items-start justify-center overflow-y-auto p-4 md:p-10" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-5xl' : 'max-w-3xl'}`}>
        <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-xl font-bold text-gray-900">{title}</h2>
            {subtitle && <p className="text-sm text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  )
}

const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:bg-gray-50 disabled:text-gray-400'
const buttonClass = 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const primaryButton = `${buttonClass} bg-primary text-white hover:bg-primary-700`
const secondaryButton = `${buttonClass} bg-white border border-gray-300 text-gray-700 hover:bg-gray-50`

function Field({ label, hint, children, locked }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">
        {label}{locked && <span className="ml-2 normal-case tracking-normal font-normal text-amber-600">locked while live</span>}
      </span>
      {children}
      {hint && <span className="block text-xs text-gray-400 mt-1">{hint}</span>}
    </label>
  )
}

/* ── Details form ────────────────────────────────────────────────── */

function toForm(bundle = {}) {
  return {
    name: bundle.name || '',
    slug: bundle.slug || '',
    description: bundle.description || '',
    priceExVat: bundle.priceExVat != null ? String(bundle.priceExVat) : '',
    featuredImageUrl: bundle.featuredImageUrl || '',
    isFeatured: Boolean(bundle.isFeatured),
    displayOrder: String(bundle.displayOrder ?? 0),
    print: (bundle.includedDecorationMethods || ['print']).includes('print'),
    embroidery: (bundle.includedDecorationMethods || []).includes('embroidery'),
    includedLogoCount: String(bundle.includedLogoCount ?? 1),
    logoPosition: bundle.logoPosition || '',
    freeDelivery: bundle.freeDelivery ?? true,
    freeGiftName: bundle.freeGift?.name || '',
    freeGiftQuantity: String(bundle.freeGift?.quantity ?? 1),
  }
}

function fromForm(form) {
  return {
    name: form.name.trim(),
    slug: form.slug.trim() || undefined,
    description: form.description.trim() || null,
    priceExVat: Number(form.priceExVat),
    featuredImageUrl: form.featuredImageUrl.trim() || null,
    isFeatured: form.isFeatured,
    displayOrder: Number.parseInt(form.displayOrder || '0', 10),
    includedDecorationMethods: [form.print && 'print', form.embroidery && 'embroidery'].filter(Boolean),
    includedLogoCount: Number.parseInt(form.includedLogoCount || '0', 10),
    logoPosition: form.logoPosition.trim() || null,
    freeDelivery: form.freeDelivery,
    freeGift: form.freeGiftName.trim() ? { name: form.freeGiftName.trim(), quantity: Number.parseInt(form.freeGiftQuantity || '1', 10) } : null,
  }
}

// Only the fields that changed, so editing a live bundle's name doesn't trip the live-bundle locks.
function changedFields(original, next) {
  const before = fromForm(toForm(original))
  const changes = {}
  Object.keys(next).forEach(key => {
    if (next[key] === undefined) return
    if (JSON.stringify(next[key]) !== JSON.stringify(before[key])) changes[key] = next[key]
  })
  return changes
}

function DetailsForm({ form, setForm, live }) {
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const lock = key => live && LOCKED_WHEN_LIVE.has(key)
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="md:col-span-2">
        <Field label="Bundle name"><input className={inputClass} value={form.name} onChange={set('name')} placeholder="e.g. 50 Hi-Vis Vests with Free Logo" /></Field>
      </div>
      <Field label="Price (ex VAT)" locked={lock('priceExVat')}>
        <input className={inputClass} type="number" min="0" step="0.01" value={form.priceExVat} onChange={set('priceExVat')} disabled={lock('priceExVat')} />
      </Field>
      <Field label="Web address (slug)" hint="Leave empty to create one from the name" locked={lock('slug')}>
        <input className={inputClass} value={form.slug} onChange={set('slug')} disabled={lock('slug')} placeholder="50-hi-vis-vests-with-free-logo" />
      </Field>
      <div className="md:col-span-2">
        <Field label="Description"><textarea className={inputClass} rows={3} value={form.description} onChange={set('description')} /></Field>
      </div>
      <div className="md:col-span-2">
        <Field label="Image link" hint="Optional. Full https:// link to a picture of the bundle">
          <input className={inputClass} value={form.featuredImageUrl} onChange={set('featuredImageUrl')} placeholder="https://..." />
        </Field>
      </div>
      <Field label="Logo methods included" locked={lock('includedDecorationMethods')}>
        <div className="flex gap-5 py-2">
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.print} onChange={set('print')} disabled={lock('includedDecorationMethods')} /> Print</label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.embroidery} onChange={set('embroidery')} disabled={lock('includedDecorationMethods')} /> Embroidery</label>
        </div>
      </Field>
      <Field label="Logos included (0-10)" locked={lock('includedLogoCount')}>
        <input className={inputClass} type="number" min="0" max="10" value={form.includedLogoCount} onChange={set('includedLogoCount')} disabled={lock('includedLogoCount')} />
      </Field>
      <Field label="Logo position" hint="e.g. Left chest, Back" locked={lock('logoPosition')}>
        <input className={inputClass} value={form.logoPosition} onChange={set('logoPosition')} disabled={lock('logoPosition')} />
      </Field>
      <Field label="Display order" hint="Lower numbers show first">
        <input className={inputClass} type="number" min="0" value={form.displayOrder} onChange={set('displayOrder')} />
      </Field>
      <Field label="Free gift" hint="Optional, e.g. Free cap" locked={lock('freeGift')}>
        <div className="flex gap-2">
          <input className={inputClass} value={form.freeGiftName} onChange={set('freeGiftName')} disabled={lock('freeGift')} placeholder="None" />
          <input className={`${inputClass} w-24`} type="number" min="1" max="1000" value={form.freeGiftQuantity} onChange={set('freeGiftQuantity')} disabled={lock('freeGift') || !form.freeGiftName} title="Quantity" />
        </div>
      </Field>
      <div className="flex flex-col gap-2 justify-end pb-1">
        <label className={`inline-flex items-center gap-2 text-sm ${lock('freeDelivery') ? 'text-gray-400' : ''}`}><input type="checkbox" checked={form.freeDelivery} onChange={set('freeDelivery')} disabled={lock('freeDelivery')} /> Free delivery</label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isFeatured} onChange={set('isFeatured')} /> Featured (shown first)</label>
      </div>
    </div>
  )
}

/* ── Products (components) editor ────────────────────────────────── */

function ProductSearch({ onPick, disabled }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults([]); return undefined }
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const response = await fetch(`${API_BASE}/api/products?q=${encodeURIComponent(q)}&limit=8`)
        const data = await response.json().catch(() => ({}))
        setResults(Array.isArray(data.items) ? data.items : [])
      } catch {
        setResults([])
      } finally {
        setLoading(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [query])
  return (
    <div className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input className={`${inputClass} pl-9`} value={query} onChange={e => setQuery(e.target.value)} disabled={disabled}
          placeholder="Add a product: search by name or code, e.g. hi vis vest or AA91" />
        {loading && <Loader2 className="w-4 h-4 animate-spin text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />}
      </div>
      {results.length > 0 && (
        <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-xl max-h-80 overflow-y-auto">
          {results.map(item => (
            <button key={item.code} type="button" className="w-full flex items-center gap-3 px-3 py-2 hover:bg-primary-50 text-left"
              onClick={() => { onPick(item); setQuery(''); setResults([]) }}>
              {item.image ? <img src={item.image} alt="" className="w-10 h-10 object-contain rounded bg-gray-50" /> : <Package className="w-10 h-10 p-2 text-gray-300" />}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-900 truncate">{item.name}</div>
                <div className="text-xs text-gray-500">{item.code}{item.productType ? ` · ${item.productType}` : ''}{item.price ? ` · from ${money(item.price)}` : ''}</div>
              </div>
              <Plus className="w-4 h-4 text-primary" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ComponentsEditor({ rows, setRows, disabled }) {
  const total = rows.reduce((sum, row) => sum + (Number.parseInt(row.quantity, 10) || 0), 0)
  const update = (index, patch) => setRows(list => list.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  const add = item => setRows(list => {
    const code = String(item.code).toUpperCase()
    if (list.some(row => row.styleCode === code)) return list
    return [...list, { styleCode: code, quantity: '1', product: { name: item.name, image: item.image, productType: item.productType } }]
  })
  return (
    <div className="space-y-3">
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="text-left px-3 py-2">Product</th>
              <th className="text-left px-3 py-2 w-36">Code</th>
              <th className="text-left px-3 py-2 w-28">Quantity</th>
              <th className="text-left px-3 py-2 w-36">Catalogue</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-gray-400">No products yet. Search below to add one.</td></tr>
            )}
            {rows.map((row, index) => (
              <tr key={`${row.styleCode}-${index}`}>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    {row.product?.image ? <img src={row.product.image} alt="" className="w-10 h-10 object-contain rounded bg-gray-50" /> : <Package className="w-10 h-10 p-2 text-gray-300" />}
                    <div className="min-w-0">
                      <div className="font-medium text-gray-900 truncate">{row.product?.name || 'Unknown product'}</div>
                      <div className="text-xs text-gray-500">{[row.product?.brand, row.product?.productType].filter(Boolean).join(' · ')}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2">
                  <input className={inputClass} value={row.styleCode} disabled={disabled}
                    onChange={e => update(index, { styleCode: e.target.value.toUpperCase().trim(), product: null, componentStatus: null })} />
                </td>
                <td className="px-3 py-2">
                  <input className={inputClass} type="number" min="1" max="10000" value={row.quantity} disabled={disabled}
                    onChange={e => update(index, { quantity: e.target.value })} />
                </td>
                <td className="px-3 py-2">
                  {row.componentStatus === 'linked' && row.product?.liveSkuCount > 0 && <Badge className="bg-green-50 text-green-700 border-green-200">Found · {row.product.liveSkuCount} sizes</Badge>}
                  {row.componentStatus === 'linked' && !(row.product?.liveSkuCount > 0) && <Badge className="bg-red-50 text-red-700 border-red-200">No live sizes</Badge>}
                  {row.componentStatus && row.componentStatus !== 'linked' && <Badge className="bg-red-50 text-red-700 border-red-200">Not in catalogue</Badge>}
                  {!row.componentStatus && <span className="text-xs text-gray-400">Checked on save</span>}
                </td>
                <td className="px-2 py-2 text-right">
                  <button type="button" disabled={disabled} onClick={() => setRows(list => list.filter((_, i) => i !== index))}
                    className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-30" aria-label="Remove product">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-gray-50">
            <tr><td colSpan={2} className="px-3 py-2 text-right text-xs uppercase text-gray-500 font-semibold">Total items</td><td colSpan={3} className="px-3 py-2 font-bold">{total}</td></tr>
          </tfoot>
        </table>
      </div>
      <ProductSearch onPick={add} disabled={disabled} />
    </div>
  )
}

const rowsFromComponents = components => (components || []).map(c => ({
  styleCode: c.styleCode || c.requestedStyleCode || '',
  quantity: String(c.quantity),
  componentStatus: c.componentStatus,
  product: c.product,
}))

const componentsFromRows = rows => rows
  .filter(row => row.styleCode)
  .map(row => ({ styleCode: row.styleCode.trim().toUpperCase(), quantity: Number.parseInt(row.quantity, 10) }))

/* ── Editor modal (create + edit) ────────────────────────────────── */

function BundleEditor({ bundleId, onClose, onChanged }) {
  const [bundle, setBundle] = useState(null)
  const [form, setForm] = useState(toForm())
  const [rows, setRows] = useState([])
  const [tab, setTab] = useState('details')
  const [loading, setLoading] = useState(Boolean(bundleId))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState([])
  const [notice, setNotice] = useState('')
  const [pricingStatus, setPricingStatus] = useState('')
  const [audit, setAudit] = useState(null)
  const [currentId, setCurrentId] = useState(bundleId)
  const creating = !currentId

  const load = useCallback(async id => {
    if (!id) return
    setLoading(true)
    try {
      const data = await bundleApi(`/${id}`)
      setBundle(data.bundle)
      setForm(toForm(data.bundle))
      setRows(rowsFromComponents(data.bundle.components))
      setPricingStatus(data.bundle.pricingStatus)
      setAudit(null)
    } catch (error) {
      setErrors(error.errors || [error.message])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (bundleId) load(bundleId) }, [bundleId, load])

  const run = async (action, successMessage) => {
    setBusy(true)
    setErrors([])
    setNotice('')
    try {
      await action()
      if (successMessage) setNotice(successMessage)
      onChanged()
      return true
    } catch (error) {
      setErrors(error.errors || [error.message])
      return false
    } finally {
      setBusy(false)
    }
  }

  const live = bundle?.status === 'active'
  const archived = bundle?.status === 'archived'

  const create = () => run(async () => {
    const body = { ...fromForm(form), components: componentsFromRows(rows) }
    if (!body.slug) delete body.slug
    const data = await bundleApi('', { method: 'POST', body: JSON.stringify(body) })
    setCurrentId(data.bundle.id)
    await load(data.bundle.id)
    setTab('publish')
  }, 'Bundle created as a draft. Approve the pricing and publish it when it is ready.')

  const saveDetails = () => run(async () => {
    const changes = changedFields(bundle, fromForm(form))
    if (!Object.keys(changes).length) throw new Error('Nothing has changed')
    await bundleApi(`/${currentId}`, { method: 'PATCH', body: JSON.stringify(changes) })
    await load(currentId)
  }, 'Details saved.')

  const saveProducts = () => run(async () => {
    await bundleApi(`/${currentId}/components`, { method: 'PUT', body: JSON.stringify({ components: componentsFromRows(rows) }) })
    await load(currentId)
  }, 'Products saved. Changing products resets the pricing approval, so approve it again before publishing.')

  const savePricing = () => run(async () => {
    await bundleApi(`/${currentId}/pricing-status`, { method: 'PATCH', body: JSON.stringify({ pricingStatus }) })
    await load(currentId)
  }, 'Pricing status saved.')

  const changeStatus = (verb, message, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return
    run(async () => {
      await bundleApi(`/${currentId}/${verb}`, { method: 'POST', body: '{}' })
      await load(currentId)
    }, message)
  }

  useEffect(() => {
    if (tab !== 'history' || !currentId || audit) return
    bundleApi(`/${currentId}/audit`).then(data => setAudit(data.audit || [])).catch(error => setErrors(error.errors || [error.message]))
  }, [tab, currentId, audit])

  const tabs = creating
    ? [['details', 'Details'], ['products', 'Products']]
    : [['details', 'Details'], ['products', 'Products'], ['publish', 'Publishing'], ['history', 'History']]

  const title = creating ? 'New bundle' : (bundle?.name || 'Bundle')
  const subtitle = bundle ? `#${bundle.id} · ${bundle.totalItemQuantity} items · ${money(bundle.priceExVat)} ex VAT` : 'Fill in the details and products, then save. New bundles start as drafts.'

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} wide>
      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
      ) : (
        <>
          {bundle && (
            <div className="flex flex-wrap gap-2 mb-4">
              <Badge className={STATUS_STYLES[bundle.status]}>{STATUS_LABELS[bundle.status] || bundle.status}</Badge>
              <Badge className={bundle.pricingStatus === 'approved' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-amber-50 text-amber-700 border-amber-200'}>Pricing: {PRICING_LABELS[bundle.pricingStatus] || bundle.pricingStatus}</Badge>
              <Badge className={bundle.catalogueStatus === 'complete' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}>{CATALOGUE_LABELS[bundle.catalogueStatus] || bundle.catalogueStatus}</Badge>
              <Badge className={bundle.orderable ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-100 text-gray-600 border-gray-200'}>{bundle.orderable ? 'Customers can order' : 'Not orderable'}</Badge>
            </div>
          )}

          <div className="flex gap-1 border-b border-gray-200 mb-5">
            {tabs.map(([key, label]) => (
              <button key={key} onClick={() => { setTab(key); setErrors([]); setNotice('') }}
                className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === key ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                {label}
              </button>
            ))}
          </div>

          <ErrorBox errors={errors} onClose={() => setErrors([])} />
          <Notice message={notice} onClose={() => setNotice('')} />

          {live && (tab === 'details' || tab === 'products') && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg p-3 mb-4">
              This bundle is live. Price, products and logo settings are locked so customers don’t see them change mid-order.
              To change them, <button className="underline font-semibold" onClick={() => setTab('publish')}>unpublish it</button> first.
            </div>
          )}

          {tab === 'details' && (
            <>
              <DetailsForm form={form} setForm={setForm} live={live} />
              <div className="flex justify-end gap-2 mt-6">
                {creating
                  ? <button className={primaryButton} onClick={() => setTab('products')}>Next: products <ChevronRight className="w-4 h-4" /></button>
                  : <button className={primaryButton} onClick={saveDetails} disabled={busy || archived}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save details</button>}
              </div>
            </>
          )}

          {tab === 'products' && (
            <>
              <ComponentsEditor rows={rows} setRows={setRows} disabled={live || archived} />
              <div className="flex justify-end gap-2 mt-6">
                {creating ? (
                  <>
                    <button className={secondaryButton} onClick={() => setTab('details')}><ChevronLeft className="w-4 h-4" /> Back</button>
                    <button className={primaryButton} onClick={create} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Create bundle</button>
                  </>
                ) : (
                  <button className={primaryButton} onClick={saveProducts} disabled={busy || live || archived}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save products</button>
                )}
              </div>
            </>
          )}

          {tab === 'publish' && bundle && (
            <div className="space-y-6">
              <Card className="p-5">
                <h3 className="font-bold text-gray-900 mb-1">1. Pricing approval</h3>
                <p className="text-sm text-gray-500 mb-3">A bundle can only go live once its pricing is approved. Approval needs every product to be found in the catalogue.</p>
                <div className="flex flex-wrap gap-2 items-center">
                  <select className={`${inputClass} w-64`} value={pricingStatus} onChange={e => setPricingStatus(e.target.value)} disabled={busy || archived}>
                    {Object.entries(PRICING_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button className={primaryButton} onClick={savePricing} disabled={busy || archived || pricingStatus === bundle.pricingStatus}>Save pricing status</button>
                </div>
                {bundle.competitorPriceExVat != null && <p className="text-xs text-gray-500 mt-3">Competitor price for this bundle: {money(bundle.competitorPriceExVat)} ex VAT</p>}
              </Card>

              <Card className="p-5">
                <h3 className="font-bold text-gray-900 mb-1">2. Website status</h3>
                <p className="text-sm text-gray-500 mb-3">
                  {live && 'Live: customers can see and order this bundle.'}
                  {bundle.status === 'draft' && 'Draft: shown on the website as “preview only”. Customers cannot order it.'}
                  {archived && 'Archived: removed from the website.'}
                </p>
                {bundle.publishBlockReason && !live && <p className="text-sm text-amber-700 bg-amber-50 rounded-lg p-2 mb-3">Note: {bundle.publishBlockReason}</p>}
                <div className="flex flex-wrap gap-2">
                  {bundle.status === 'draft' && (
                    <button className={`${buttonClass} bg-green-600 text-white hover:bg-green-700`} disabled={busy}
                      onClick={() => changeStatus('publish', 'Bundle is now live.', `Publish “${bundle.name}” at ${money(bundle.priceExVat)} ex VAT? Customers will be able to order it.`)}>
                      <Eye className="w-4 h-4" /> Publish (go live)
                    </button>
                  )}
                  {live && (
                    <button className={secondaryButton} disabled={busy}
                      onClick={() => changeStatus('unpublish', 'Bundle moved back to draft.', 'Take this bundle off sale and back to draft?')}>
                      <EyeOff className="w-4 h-4" /> Unpublish (back to draft)
                    </button>
                  )}
                  {!archived && (
                    <button className={`${buttonClass} bg-white border border-red-200 text-red-600 hover:bg-red-50`} disabled={busy}
                      onClick={() => changeStatus('archive', 'Bundle archived.', `Archive “${bundle.name}”? It will be removed from the website. Archived bundles cannot be edited again.`)}>
                      <Archive className="w-4 h-4" /> Archive
                    </button>
                  )}
                </div>
              </Card>

              {(bundle.sourceKey || bundle.sourceIncludeText) && (
                <p className="text-xs text-gray-400">Source: {bundle.sourceKey}{bundle.sourceBundleNumber ? ` #${bundle.sourceBundleNumber}` : ''}{bundle.sourceIncludeText ? ` · “${bundle.sourceIncludeText}”` : ''}</p>
              )}
            </div>
          )}

          {tab === 'history' && (
            audit == null ? <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div> : (
              audit.length === 0 ? <p className="text-sm text-gray-400 py-6 text-center">No changes recorded yet.</p> : (
                <ul className="divide-y divide-gray-100">
                  {audit.map(entry => (
                    <li key={entry.id} className="py-3">
                      <div className="flex items-center gap-2 text-sm">
                        <History className="w-4 h-4 text-gray-400" />
                        <span className="font-semibold text-gray-900">{String(entry.action).replace(/_/g, ' ')}</span>
                        <span className="text-gray-500">by {entry.admin_name || entry.admin_email || 'system'}</span>
                        <span className="ml-auto text-xs text-gray-400">{when(entry.created_at)}</span>
                      </div>
                      {entry.changes && (
                        <pre className="mt-2 text-xs bg-gray-50 rounded-lg p-2 overflow-x-auto text-gray-600">{JSON.stringify(entry.changes, null, 2)}</pre>
                      )}
                    </li>
                  ))}
                </ul>
              )
            )
          )}
        </>
      )}
    </Modal>
  )
}

/* ── Bulk import modal ───────────────────────────────────────────── */

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function BulkImport({ onClose, onChanged }) {
  const [fileName, setFileName] = useState('')
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState(null)
  const [validation, setValidation] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState([])
  const fileInput = useRef(null)

  const reset = () => { setValidation(null); setResult(null); setErrors([]) }

  const readFile = async file => {
    if (!file) return
    setFileName(file.name)
    const content = await file.text()
    setText(content)
    const next = parseBulkFile(content, file.name)
    setParsed(next)
    reset()
  }

  const onTextChange = value => {
    setText(value)
    setFileName('')
    setParsed(value.trim() ? parseBulkFile(value) : null)
    reset()
  }

  const validate = async () => {
    setBusy(true)
    setErrors([])
    setResult(null)
    try {
      const response = await adminFetch(`${API_BASE}/api/admin/bundles/bulk/validate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bundles: parsed.bundles }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.status === 401 || response.status === 403) throw new Error(data.message || 'You are not allowed to manage bundles')
      setValidation(data)
    } catch (error) {
      setErrors([error.message])
    } finally {
      setBusy(false)
    }
  }

  const upsert = async () => {
    if (!window.confirm(`Save ${parsed.bundles.length} bundle(s) as drafts?`)) return
    setBusy(true)
    setErrors([])
    try {
      const data = await bundleApi('/bulk/upsert', { method: 'POST', body: JSON.stringify({ bundles: parsed.bundles }) })
      setResult(data)
      setValidation(null)
      onChanged()
    } catch (error) {
      setErrors(error.errors || [error.message])
    } finally {
      setBusy(false)
    }
  }

  const fileErrors = parsed?.errors || []
  const count = parsed?.bundles?.length || 0
  const ready = count > 0 && !fileErrors.length

  return (
    <Modal title="Bulk import bundles" subtitle="Add or update up to 100 draft bundles at once from a CSV (Excel / Google Sheets) or JSON file." onClose={onClose} wide>
      <div className="grid md:grid-cols-3 gap-3 mb-5 text-sm">
        {[['1', 'Download the template', 'Fill one row per bundle. Products go in one cell as CODE:QTY; CODE:QTY'],
          ['2', 'Upload & check', 'We check every bundle and product code. Nothing is saved yet.'],
          ['3', 'Import', 'All bundles are saved as drafts. Approve pricing and publish each one when ready.']].map(([n, t, d]) => (
          <div key={n} className="rounded-xl bg-gray-50 p-3">
            <div className="font-bold text-gray-900"><span className="inline-flex w-6 h-6 rounded-full bg-primary text-white text-xs items-center justify-center mr-2">{n}</span>{t}</div>
            <p className="text-gray-500 mt-1">{d}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <button className={secondaryButton} onClick={() => download('bundles-template.csv', CSV_TEMPLATE, 'text/csv')}><Download className="w-4 h-4" /> CSV template</button>
        <button className={secondaryButton} onClick={() => download('bundles-template.json', JSON_TEMPLATE, 'application/json')}><Download className="w-4 h-4" /> JSON template</button>
        <input ref={fileInput} type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={e => { readFile(e.target.files?.[0]); e.target.value = '' }} />
        <button className={primaryButton} onClick={() => fileInput.current?.click()}><FileUp className="w-4 h-4" /> Upload file</button>
        {fileName && <span className="self-center text-sm text-gray-500">{fileName}</span>}
      </div>

      <Field label="Or paste CSV / JSON here">
        <textarea className={`${inputClass} font-mono text-xs`} rows={7} value={text} onChange={e => onTextChange(e.target.value)} placeholder="reference,name,priceExVat,components,..." />
      </Field>

      <div className="mt-4">
        <ErrorBox errors={[...fileErrors, ...errors]} onClose={errors.length ? () => setErrors([]) : null} />
        {parsed?.warnings?.length > 0 && <p className="text-xs text-amber-600 mb-2">{parsed.warnings.join(' · ')}</p>}
        {count > 0 && !fileErrors.length && !validation && !result && <p className="text-sm text-gray-600 mb-3">{count} bundle(s) read from the file. Click “Check file” next.</p>}
        {count > 100 && <p className="text-sm text-red-600 mb-3">Only 100 bundles can be imported at once. Split the file.</p>}
      </div>

      {validation && (
        <div className="mb-4">
          {validation.valid
            ? <Notice message={`All ${validation.results?.length || count} bundle(s) passed. Click Import to save them as drafts.`} />
            : <ErrorBox errors={(validation.errors || []).slice(0, 50).concat(validation.errors?.length > 50 ? [`…and ${validation.errors.length - 50} more`] : [])} />}
          {validation.results?.length > 0 && (
            <div className="border border-gray-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500 sticky top-0">
                  <tr><th className="text-left px-3 py-2">Reference</th><th className="text-left px-3 py-2">Will</th><th className="text-left px-3 py-2">Result</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {validation.results.map(r => (
                    <tr key={r.reference}>
                      <td className="px-3 py-2 font-mono text-xs">{r.reference}</td>
                      <td className="px-3 py-2">{r.action === 'update' ? `Update #${r.bundleId}` : 'Create new'}</td>
                      <td className="px-3 py-2">{r.valid ? <span className="text-green-600 font-semibold">OK</span> : <span className="text-red-600">{r.errors.join('; ')}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {result && (
        <Notice message={`Imported: ${result.created} created, ${result.updated} updated. They are drafts. Open each one to approve pricing and publish.`} />
      )}

      <div className="flex justify-end gap-2 mt-4">
        <button className={secondaryButton} onClick={onClose}>Close</button>
        <button className={secondaryButton} onClick={validate} disabled={!ready || busy || count > 100}>{busy && !validation ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Check file</button>
        <button className={primaryButton} onClick={upsert} disabled={!validation?.valid || busy}>{busy && validation ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Import {count || ''} bundle(s)</button>
      </div>
    </Modal>
  )
}

/* ── Page ────────────────────────────────────────────────────────── */

const FILTERS = [['', 'All'], ['active', 'Live'], ['draft', 'Drafts'], ['archived', 'Archived']]
const PAGE_SIZE = 50

const Bundles = () => {
  const [bundles, setBundles] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [errors, setErrors] = useState([])
  const [editing, setEditing] = useState(null) // bundle id, 'new', or null
  const [bulkOpen, setBulkOpen] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1) }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    setErrors([])
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) })
      if (status) params.set('status', status)
      if (debouncedSearch) params.set('search', debouncedSearch)
      const data = await bundleApi(`?${params}`)
      setBundles(data.bundles || [])
      setTotal(data.total || 0)
    } catch (error) {
      setErrors(error.status === 403 ? ['Your account is not allowed to manage bundles.'] : (error.errors || [error.message]))
    } finally {
      setLoading(false)
    }
  }, [page, status, debouncedSearch])

  useEffect(() => { load() }, [load])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const closeModal = () => { setEditing(null); setBulkOpen(false); if (dirty) { setDirty(false); load() } }
  const markDirty = useCallback(() => setDirty(true), [])

  const summary = useMemo(() => {
    const live = bundles.filter(b => b.status === 'active').length
    const problems = bundles.filter(b => b.catalogueStatus !== 'complete' && b.status !== 'archived').length
    return { live, problems }
  }, [bundles])

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-3"><Layers className="w-8 h-8 text-primary" /> Bundles</h1>
          <p className="text-gray-500 mt-2">Create, edit, publish and bulk import fixed-price bundles shown on the website.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondaryButton} onClick={load} disabled={loading}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
          <button className={secondaryButton} onClick={() => setBulkOpen(true)}><FileUp className="w-4 h-4" /> Bulk import</button>
          <button className={primaryButton} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New bundle</button>
        </div>
      </div>

      <ErrorBox errors={errors} onClose={() => setErrors([])} />

      <Card className="p-0 overflow-hidden">
        <div className="flex flex-wrap gap-3 items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50/50">
          <div className="flex gap-1 bg-white border border-gray-200 rounded-lg p-1">
            {FILTERS.map(([value, label]) => (
              <button key={value || 'all'} onClick={() => { setStatus(value); setPage(1) }}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold ${status === value ? 'bg-primary text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{label}</button>
            ))}
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className={`${inputClass} pl-9`} placeholder="Search name or web address" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>

        <div className="px-5 py-2 text-xs text-gray-500 border-b border-gray-100">
          {total} bundle(s){!loading && bundles.length > 0 && <> · on this page: {summary.live} live{summary.problems > 0 && <span className="text-red-600"> · {summary.problems} with missing products</span>}</>}
        </div>

        {loading ? (
          <div className="py-20 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
        ) : bundles.length === 0 ? (
          <div className="py-16 text-center text-gray-400">No bundles found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-gray-500 bg-white">
                <tr className="border-b border-gray-100">
                  <th className="text-left px-5 py-3">Bundle</th>
                  <th className="text-right px-3 py-3">Price ex VAT</th>
                  <th className="text-right px-3 py-3">Items</th>
                  <th className="text-left px-3 py-3">Status</th>
                  <th className="text-left px-3 py-3">Pricing</th>
                  <th className="text-left px-3 py-3">Products</th>
                  <th className="text-left px-3 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {bundles.map(bundle => (
                  <tr key={bundle.id} className="hover:bg-primary-50/40 cursor-pointer" onClick={() => setEditing(bundle.id)}>
                    <td className="px-5 py-3">
                      <div className="font-semibold text-gray-900">{bundle.name}</div>
                      <div className="text-xs text-gray-400">#{bundle.id} · {bundle.slug}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">{money(bundle.priceExVat)}</td>
                    <td className="px-3 py-3 text-right">{bundle.totalItemQuantity}</td>
                    <td className="px-3 py-3"><Badge className={STATUS_STYLES[bundle.status]}>{STATUS_LABELS[bundle.status] || bundle.status}</Badge></td>
                    <td className="px-3 py-3"><Badge className={bundle.pricingStatus === 'approved' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-amber-50 text-amber-700 border-amber-200'}>{PRICING_LABELS[bundle.pricingStatus] || bundle.pricingStatus}</Badge></td>
                    <td className="px-3 py-3"><Badge className={bundle.catalogueStatus === 'complete' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}>{CATALOGUE_LABELS[bundle.catalogueStatus] || bundle.catalogueStatus}</Badge></td>
                    <td className="px-3 py-3 text-xs text-gray-500 whitespace-nowrap">{when(bundle.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-100 text-sm">
            <span className="text-gray-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button className={secondaryButton} onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1 || loading}><ChevronLeft className="w-4 h-4" /> Previous</button>
              <button className={secondaryButton} onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages || loading}>Next <ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>
        )}
      </Card>

      {editing && <BundleEditor bundleId={editing === 'new' ? null : editing} onClose={closeModal} onChanged={markDirty} />}
      {bulkOpen && <BulkImport onClose={closeModal} onChanged={markDirty} />}
    </div>
  )
}

export default Bundles
