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
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 17v4h16v-4"/>'
};
export const icon = (name, size=19) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const button = (label,action,{symbol='',kind='',id='',disabled=false}={}) => `<button type="button" class="button ${kind}" data-action="${action}" ${id ? `data-id="${esc(id)}"` : ''} ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol,17) : ''}<span>${label}</span></button>`;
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
