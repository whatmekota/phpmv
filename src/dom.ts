/**
 * The page's small DOM helpers, for the parts built outside page.ts (the
 * clips step's own clips, steering, the timeline's zoom and painting). The
 * same as page.ts has them, so those parts look and behave the same.
 */

export type Kid = Node | string | null | false | undefined

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class')
      el.className = String(v)
    else if (k.startsWith('on') && typeof v === 'function')
      el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'value' && 'value' in el)
      (el as HTMLInputElement).value = String(v)
    else if (k === 'checked' && 'checked' in el)
      (el as HTMLInputElement).checked = !!v
    else if (v !== undefined && v !== null && v !== false)
      el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids) {
    if (c !== null && c !== false && c !== undefined)
      el.append(c)
  }
  if (el instanceof HTMLInputElement && el.type === 'range') {
    fillRange(el)
    el.addEventListener('input', () => fillRange(el))
  }
  return el
}

/** How far along a slider is, for its filled track (--pct). */
export function fillRange(el: HTMLInputElement) {
  const lo = Number(el.min || 0)
  const hi = Number(el.max || 100)
  const f = hi > lo ? (Number(el.value) - lo) / (hi - lo) : 0
  el.style.setProperty('--pct', `${Math.round(Math.max(0, Math.min(1, f)) * 1000) / 10}%`)
}

export function select(value: string, options: [string, string][], onChange: (v: string) => void, label?: string): HTMLSelectElement {
  const s = h('select', { 'class': 'phpmv-input', 'aria-label': label, 'onchange': () => onChange(s.value) }, ...options.map(([v, l]) => h('option', { value: v }, l)))
  s.value = value
  return s
}

export function field(label: string, control: Node, hint?: string): HTMLElement {
  return h('label', { class: 'phpmv-field' }, h('span', { class: 'phpmv-label' }, label), control, hint ? h('span', { class: 'phpmv-hint' }, hint) : null)
}

/** An on/off setting: its words, then a switch. */
export function check(on: boolean, label: string, onchange: (v: boolean) => void, title?: string) {
  return h('label', { class: 'phpmv-check', title }, h('span', { class: 'phpmv-check-text' }, label), h('input', { 'type': 'checkbox', 'role': 'switch', 'class': 'phpmv-switch', 'checked': on, 'aria-checked': String(on), 'onchange': (e: Event) => onchange((e.target as HTMLInputElement).checked) }))
}

/** A row of buttons, one pressed. */
export function segmented<T extends string>(value: T, options: { value: T, label: string, title?: string }[], onPick: (v: T) => void, label: string): HTMLElement {
  return h('div', { 'class': 'phpmv-seg', 'role': 'radiogroup', 'aria-label': label }, ...options.map(o =>
    h('button', { 'type': 'button', 'role': 'radio', 'aria-checked': String(o.value === value), 'class': o.value === value ? 'phpmv-on' : '', 'title': o.title, 'onclick': () => onPick(o.value) }, o.label)))
}

const X_ICON = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>'

/**
 * Tags as chips with a box to add one (Enter or a comma), the library's
 * tags suggested. `onChange` gets the whole list.
 */
export function tagChips(tags: readonly string[], known: readonly string[], onChange: (tags: string[]) => void, placeholder: string, label: string): HTMLElement {
  const id = `phpmv-tags-${Math.random().toString(36).slice(2, 8)}`
  const add = (text: string) => {
    const t = text.trim().toLowerCase().replace(/,$/, '').trim()
    if (t && !tags.includes(t))
      onChange([...tags, t])
  }
  const input = h('input', { 'class': 'phpmv-chip-input', 'list': id, 'placeholder': tags.length ? 'Add a tag' : placeholder, 'aria-label': label, 'onkeydown': (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) {
      e.preventDefault()
      add(input.value)
    }
    else if (e.key === 'Backspace' && !input.value && tags.length) {
      onChange(tags.slice(0, -1))
    }
  }, 'onchange': () => {
    if (input.value.trim() && known.includes(input.value.trim().toLowerCase()))
      add(input.value)
  } })
  return h('div', { class: 'phpmv-chips', onclick: () => input.focus() }, ...tags.map((t) => {
    const x = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': `Remove ${t}`, 'onclick': () => onChange(tags.filter(y => y !== t)) })
    x.innerHTML = X_ICON
    return h('span', { class: 'phpmv-chip' }, t, x)
  }), input, h('datalist', { id }, ...known.filter(t => !tags.includes(t)).slice(0, 300).map(t => h('option', { value: t }))))
}

/** A small round x button. */
export function xButton(label: string, onclick: () => void): HTMLButtonElement {
  const b = h('button', { 'type': 'button', 'class': 'phpmv-chip-x', 'aria-label': label, 'title': label, onclick })
  b.innerHTML = X_ICON
  return b
}
