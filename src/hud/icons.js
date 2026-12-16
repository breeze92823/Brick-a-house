// Inline SVG icons for the HUD (chunky, outlined, game style).
const S = (body, vb = '0 0 64 64') => `<svg viewBox="${vb}" aria-hidden="true">${body}</svg>`
const OUT = 'stroke="#10203a" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"'

export const ICON = {
  coin: S(`<circle cx="32" cy="32" r="26" fill="#ffc21f" ${OUT}/><circle cx="32" cy="32" r="17" fill="#ffd95a" stroke="#e09a00" stroke-width="3"/><path d="M32 21v22M26 27h9a4 4 0 0 1 0 8h-7" fill="none" stroke="#c07800" stroke-width="4" stroke-linecap="round"/>`),
  trophy: S(`<path d="M18 10h28v12a14 14 0 0 1-28 0z" fill="#ffd23a" ${OUT}/><path d="M18 14H9a9 9 0 0 0 11 12M46 14h9a9 9 0 0 1-11 12" fill="none" ${OUT}/><path d="M28 36h8v8h-8z" fill="#ffb020" ${OUT}/><path d="M20 46h24v8H20z" fill="#b8763f" ${OUT}/>`),
  shop: S(`<path d="M8 22h48l-6 30H14z" fill="#ff3b4e" ${OUT}/><path d="M20 22l8-14M44 22l-8-14" fill="none" ${OUT}/><path d="M18 32h28M20 42h24" stroke="#c4162b" stroke-width="4"/>`),
  paw: S(`<ellipse cx="32" cy="42" rx="14" ry="12" fill="#ff9a6a" ${OUT}/><circle cx="14" cy="28" r="7" fill="#ff9a6a" ${OUT}/><circle cx="50" cy="28" r="7" fill="#ff9a6a" ${OUT}/><circle cx="24" cy="15" r="7" fill="#ff9a6a" ${OUT}/><circle cx="40" cy="15" r="7" fill="#ff9a6a" ${OUT}/>`),
  stats: S(`<path d="M8 56h48" ${OUT}/><rect x="12" y="34" width="10" height="20" fill="#ff4d5e" ${OUT}/><rect x="27" y="22" width="10" height="32" fill="#ffd23a" ${OUT}/><rect x="42" y="10" width="10" height="44" fill="#38e06a" ${OUT}/>`),
  news: S(`<path d="M12 8h32l8 8v40H12z" fill="#ffe3d0" ${OUT}/><path d="M20 22h24M20 32h24M20 42h16" stroke="#e2513b" stroke-width="4" stroke-linecap="round"/><path d="M44 8v8h8" fill="#ffc2a8" ${OUT}/>`),
  gift: S(`<rect x="10" y="26" width="44" height="30" rx="3" fill="#ff4d5e" ${OUT}/><rect x="7" y="18" width="50" height="11" rx="3" fill="#ff6b7a" ${OUT}/><path d="M32 18v38" stroke="#ffd23a" stroke-width="8"/><path d="M32 18c-4-10-16-12-16-4s12 4 16 4c4 0 16 4 16-4s-12-6-16 4z" fill="#ffd23a" ${OUT}/>`),
  crate: S(`<path d="M8 20l24-10 24 10v28L32 58 8 48z" fill="#c98a4a" ${OUT}/><path d="M8 20l24 10 24-10M32 30v28" fill="none" ${OUT}/><path d="M14 27l12 5M14 36l12 5M38 32l12-5M38 41l12-5" stroke="#8a5528" stroke-width="3"/><circle cx="46" cy="12" r="6" fill="#6fe8ff" ${OUT}/>`),
  close: S(`<path d="M18 18l28 28M46 18L18 46" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round"/>`),
  music: S(`<path d="M24 46V14l26-6v32" fill="none" ${OUT}/><circle cx="18" cy="46" r="7" fill="#ffffff" ${OUT}/><circle cx="44" cy="40" r="7" fill="#ffffff" ${OUT}/>`),
  sound: S(`<path d="M10 24h10l14-12v40L20 40H10z" fill="#ffffff" ${OUT}/><path d="M42 22a14 14 0 0 1 0 20M48 16a22 22 0 0 1 0 32" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>`),
  lock: S(`<rect x="14" y="28" width="36" height="28" rx="5" fill="#ffd23a" ${OUT}/><path d="M22 28v-8a10 10 0 0 1 20 0v8" fill="none" ${OUT}/>`),
  star: S(`<path d="M32 6l7.6 16.4L58 24.6 44.5 37l3.6 18L32 46l-16.1 9 3.6-18L6 24.6l18.4-2.2z" fill="#ffd23a" ${OUT}/>`),
  boot: S(`<path d="M18 8h16v24l18 8v14H12V40z" fill="#2fc6ff" ${OUT}/><path d="M12 48h40" stroke="#10203a" stroke-width="4"/>`),
  spring: S(`<path d="M16 54h32M16 10h32M20 46l24-6-24-6 24-6-24-6 24-6" fill="none" ${OUT}/>`),
  brick: S(`<rect x="6" y="22" width="52" height="22" rx="3" fill="#d9603f" ${OUT}/><path d="M6 33h52M24 22v11M42 33v11" stroke="#10203a" stroke-width="3"/>`),
  egg: S(`<path d="M32 6c12 0 22 20 22 34a22 22 0 0 1-44 0C10 26 20 6 32 6z" fill="#ffe7b0" ${OUT}/><circle cx="24" cy="34" r="4" fill="#ffb020"/><circle cx="40" cy="26" r="5" fill="#ffb020"/><circle cx="36" cy="46" r="3" fill="#ffb020"/>`),
  hat: S(`<path d="M8 44h48v6H8z" fill="#ffd21f" ${OUT}/><path d="M12 44a20 20 0 0 1 40 0z" fill="#ffd21f" ${OUT}/><path d="M32 24v20" stroke="#10203a" stroke-width="3"/>`),
  truck: S(`<path d="M6 20h30v24H6zM36 28h12l10 10v6H36z" fill="#ffd21f" ${OUT}/><circle cx="16" cy="48" r="6" fill="#2a2f3a" ${OUT}/><circle cx="46" cy="48" r="6" fill="#2a2f3a" ${OUT}/>`),
  wheel: S(`<circle cx="32" cy="34" r="24" fill="#ffd23a" ${OUT}/><path d="M32 34L32 10A24 24 0 0 1 53 22z" fill="#ff4d5e"/><path d="M32 34L53 46A24 24 0 0 1 32 58z" fill="#2fc6ff"/><path d="M32 34L11 46A24 24 0 0 1 11 22z" fill="#38e06a"/><circle cx="32" cy="34" r="24" fill="none" ${OUT}/><path d="M26 4h12l-6 10z" fill="#ff2d4a" ${OUT}/>`),
  play: S(`<path d="M20 12l32 20-32 20z" fill="#ffffff" ${OUT}/>`),
  bolt: S(`<path d="M36 4L12 36h16l-4 24 24-32H32z" fill="#ffd23a" ${OUT}/>`),
  clock: S(`<circle cx="32" cy="32" r="24" fill="#ffffff" ${OUT}/><path d="M32 18v14l10 6" fill="none" ${OUT}/>`),
}
