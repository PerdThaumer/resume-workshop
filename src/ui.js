const paths = {
  logo:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7m-7 4h7"/>',
  home:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
  folder:'<path d="M3 7h7l2 2h9v11H3zM3 7V5h7l2 2h7v2"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back:'<path d="M19 12H5m6-6-6 6 6 6"/>', up:'<path d="m6 15 6-6 6 6"/>', down:'<path d="m6 9 6 6 6-6"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7m-2-13v6h6m3-4v5l3 2"/>',
  redo:'<path d="M20 5v6h-6m6 0a8 8 0 1 0-3 8"/>',
  undo:'<path d="M4 5v6h6M4 11a8 8 0 1 1 3 8"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  pencil:'<path d="m4 20 4-1L20 7l-3-3L5 16zM15 6l3 3"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.95 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.58 15 1.7 1.7 0 0 0 3.02 14H3v-4h.02A1.7 1.7 0 0 0 4.58 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 8.95 4.6 1.7 1.7 0 0 0 10 3.02V3h4v.02a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9 1.7 1.7 0 0 0 20.98 10H21v4h-.02A1.7 1.7 0 0 0 19.4 15Z"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  folderPlus:'<path d="M3 7h6l2 2h10v11H3z"/><path d="M3 7V5h6l2 2h8"/><path d="M12 12v5m-2.5-2.5h5"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 11v6m4-6v6"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3m-6 0 3 3"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
  sparkles:'<path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8zM5 14l.6 1.4L7 16l-1.4.6L5 18l-.6-1.4L3 16l1.4-.6z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  check:'<path d="m5 12 4 4L19 6"/>'
};
export const icon = (name, size=19) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
/**
 * 渲染一个带 data-action 的按钮。
 * 约定为 button(label, action, options)，避免把显示文案误当作 action。
 */
export function button(label,action,options={}) {
  if (arguments.length>3 || !options || typeof options!=='object' || Array.isArray(options)) {
    throw new TypeError('button(label, action, options) 只接受三个参数，第三个参数必须是对象。');
  }
  const {symbol='',kind='',id='',disabled=false}=options;
  return `<button type="button" class="button ${kind}" data-action="${esc(action)}" ${id ? `data-id="${esc(id)}"` : ''} ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol,17) : ''}<span>${esc(label)}</span></button>`;
}
export const input = (label,key,value,opts={}) => `<label class="field"><span>${label}</span>${opts.options ?
  `<select data-bind="${key}">${Object.entries(opts.options).map(([id,name])=>`<option value="${esc(id)}" ${id===String(value)?'selected':''}>${esc(name)}</option>`).join('')}</select>` :
  opts.area ? `<textarea data-bind="${key}" maxlength="${opts.max || 12000}" rows="${opts.rows || 4}" placeholder="${esc(opts.placeholder)}">${esc(value)}</textarea>` :
  `<input data-bind="${key}" type="${opts.type || 'text'}" value="${esc(value)}" ${opts.type==='number' ? `min="${opts.min}" max="${opts.max}" step="${opts.step || 1}"` : `maxlength="${opts.max || 200}"`} placeholder="${esc(opts.placeholder)}">`}</label>`;
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
