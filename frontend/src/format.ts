const locales: Record<string, string> = { fr: 'fr-TN', ar: 'ar-TN', en: 'en-GB' }

export function number(value: number, language: string) {
  return new Intl.NumberFormat(locales[language] ?? 'fr-TN', { maximumFractionDigits: 2 }).format(value)
}

export function date(value: string, language: string) {
  return new Intl.DateTimeFormat(locales[language] ?? 'fr-TN', {
    timeZone: 'Africa/Tunis', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23',
  }).format(new Date(value))
}

export function timeOfDay(value: string, language: string) {
  return new Intl.DateTimeFormat(locales[language] ?? 'fr-TN', {
    timeZone: 'Africa/Tunis', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value))
}

/** Minutes since midnight in Africa/Tunis. */
export function tunisDayMinutes(value: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Tunis', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(part => [part.type, part.value]))
  return Number(parts.hour) * 60 + Number(parts.minute)
}

function tunisParts(value: Date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(value).map(part => [part.type, part.value]))
}

export function tomorrowMorning() {
  const parts = tunisParts(new Date(Date.now() + 86_400_000))
  return `${parts.year}-${parts.month}-${parts.day}T09:00`
}

export function tunisInputToISO(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(value)) throw new Error('invalid_date')
  const normalized = value.length === 16 ? `${value}:00` : value
  const guess = Date.parse(`${normalized}Z`)
  if (!Number.isFinite(guess)) throw new Error('invalid_date')
  const parts = tunisParts(new Date(guess))
  const represented = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second,
    new Date(guess).getUTCMilliseconds())
  const result = new Date(guess - (represented - guess))
  const actual = tunisParts(result)
  if (`${actual.year}-${actual.month}-${actual.day}T${actual.hour}:${actual.minute}:${actual.second}` !== normalized.slice(0, 19)) {
    throw new Error('invalid_date')
  }
  return result.toISOString()
}

export function isoToTunisInput(value: string) {
  const instant = new Date(value)
  const parts = tunisParts(instant)
  const base = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
  const milliseconds = instant.getUTCMilliseconds()
  return base + (parts.second !== '00' || milliseconds ? `:${parts.second}` : '')
    + (milliseconds ? `.${String(milliseconds).padStart(3, '0')}` : '')
}
