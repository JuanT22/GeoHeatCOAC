import { describe, expect, it } from 'vitest'
import { escapar } from './formato'

// Leaflet y ECharts insertan los tooltips como HTML: escapar() es la defensa contra XSS en nombres de barrios,
// oficiales y prospectos que llegan de usuarios y archivos de ingesta.
describe('escapar', () => {
  it.each([
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ["'", '&#39;'],
  ])('escapa %s', (caracter, entidad) => {
    expect(escapar(caracter)).toBe(entidad)
  })

  it('neutraliza una etiqueta <script>', () => {
    expect(escapar('<script>alert("xss")</script>')).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
  })

  it('neutraliza atributos de evento en etiquetas', () => {
    const resultado = escapar(`<img src=x onerror='alert(1)'>`)
    expect(resultado).toBe('&lt;img src=x onerror=&#39;alert(1)&#39;&gt;')
    expect(resultado).not.toMatch(/[<>"']/)
  })

  it('impide salir de un atributo entre comillas', () => {
    expect(escapar('" onmouseover="alert(1)')).toBe('&quot; onmouseover=&quot;alert(1)')
    expect(escapar("' onfocus='alert(1)")).toBe('&#39; onfocus=&#39;alert(1)')
  })

  it('escapa primero el & para no corromper las entidades', () => {
    expect(escapar('&lt;')).toBe('&amp;lt;')
    expect(escapar('a & b <c>')).toBe('a &amp; b &lt;c&gt;')
  })

  it('no altera texto normal, tildes ni eñes', () => {
    for (const texto of ['', 'San Sebastián', 'Piñas', 'Zona 2 - R5', 'Cartera: $23.758 (10 créditos)']) {
      expect(escapar(texto)).toBe(texto)
    }
  })

  it('el resultado no contiene ningún carácter HTML activo', () => {
    const peligroso = `<a href="javascript:alert('x')">Clic & ver</a><svg/onload=alert(1)>`
    expect(escapar(peligroso)).not.toMatch(/[<>"']/)
  })
})
