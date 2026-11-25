/**
 * Input-focus safety guards for EvenHub Simulator & Companion WebView.
 * Ensures global keyboard/mouse/wheel handlers NEVER call preventDefault() or steal
 * events when the user is clicking, typing, or pasting inside editable form controls.
 */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const node = target as {
    nodeType?: number
    tagName?: string
    isContentEditable?: boolean
    getAttribute?: (name: string) => string | null
    closest?: (selector: string) => unknown
    parentElement?: unknown
  }

  // Handle text nodes inside contenteditable containers
  if (node.nodeType === 3 && node.parentElement) {
    return isEditableEventTarget(node.parentElement as EventTarget)
  }

  const tag = String(node.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
    return true
  }

  if (node.isContentEditable) return true

  const ceAttr = node.getAttribute?.('contenteditable')
  if (ceAttr !== null && ceAttr !== undefined && ceAttr.toLowerCase() !== 'false') {
    return true
  }

  if (node.getAttribute?.('role') === 'textbox') {
    return true
  }

  if (typeof node.closest === 'function') {
    if (node.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]')) {
      return true
    }
  }

  return false
}

export function shouldIgnoreGlobalEvent(event: { target: EventTarget | null; defaultPrevented?: boolean }): boolean {
  if (event.defaultPrevented) return true
  if (isEditableEventTarget(event.target)) return true
  if (typeof document !== 'undefined' && isEditableEventTarget(document.activeElement)) {
    return true
  }
  return false
}
