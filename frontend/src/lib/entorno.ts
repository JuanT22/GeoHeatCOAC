/** La web y la app de campo son cargas de página distintas: se enlazan con <a>, nunca con <Link>. */
export const ES_MOVIL = location.pathname.replace(/\/$/, '') === '/movil'
/** La app dentro del marco de teléfono (/movil en escritorio y /demo-dual). */
export const EMBEBIDA = window.self !== window.top
