export function compactNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  const absolute = Math.abs(value)
  if (absolute >= 1_000_000) return `${trimNumber(value / 1_000_000)}m`
  if (absolute >= 1_000) return `${trimNumber(value / 1_000)}k`
  return String(Math.round(value))
}

function trimNumber(value: number): string {
  return value >= 100 ? String(Math.round(value)) : value.toFixed(value >= 10 ? 1 : 2).replace(/\.0+$|(\.\d*?)0+$/u, "$1")
}

export function wholeNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return Math.round(value).toLocaleString("en-US")
}

export function percent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`
}

export function ratioPercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return percent(value * 100)
}

export function milliseconds(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  if (value < 1000) return `${Math.round(value)}ms`
  if (value < 60_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}s`
  const minutes = Math.floor(value / 60_000)
  const seconds = Math.round((value % 60_000) / 1000)
  return `${minutes}m ${seconds}s`
}

export function tokensPerSecond(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} tok/s`
}

export function money(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value === 0) return value === 0 ? "$0" : "—"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 3 : 2 }).format(value)
}

export function timeOfDay(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return new Date(value).toLocaleTimeString()
}

export function dateTime(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return new Date(value).toLocaleString()
}

export function modelLabel(model: { readonly providerID: string; readonly id: string; readonly variant?: string } | undefined): string {
  if (!model) return "unknown model"
  return `${model.providerID}/${model.id}${model.variant ? ` · ${model.variant}` : ""}`
}
