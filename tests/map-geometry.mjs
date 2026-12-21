import assert from 'node:assert/strict'

// Use the same coordinate system as a real control-wheel event. Geometry
// assertions include hit boxes in screen space, even at noninteger scales.
export async function inspectTree(page, scale, coarse = false) {
  const view = page.locator('.tree-map .map-viewport')
  await view.evaluate((el, scale) => {
    const node = el.querySelector('.tree-root .node-main').getBoundingClientRect()
    const old = new DOMMatrix(getComputedStyle(el.querySelector('.tree-space')).transform)
    el.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        clientX: node.x + node.width / 2,
        clientY: node.y + node.height / 2,
        deltaY: -Math.log(scale / old.a) / 0.008,
      }),
    )
  }, scale)
  await page.waitForFunction(
    (scale) => document.querySelector('.tree-footer .scale').textContent === Math.round(scale * 100) + '%',
    scale,
  )
  const result = await page.locator('.tree-map').evaluate((map, coarse) => {
    const problems = []
    const get = (selector) => map.querySelector(selector).getBoundingClientRect()
    for (const node of map.querySelectorAll('.tree-node')) {
      if (node.offsetWidth !== (node.classList.contains('tree-root') ? 240 : 192) || node.offsetHeight !== 101)
        problems.push('World box changed · ' + node.dataset.sectionId)
    }
    const route = (id) => get('[data-section-id="' + CSS.escape(id) + '"] .node-main')
    for (const path of map.querySelectorAll('.branches path')) {
      const from = route(path.dataset.parent)
      const to = route(path.dataset.child)
      const a = path.getPointAtLength(0).matrixTransform(path.getScreenCTM())
      const b = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM())
      if (
        Math.hypot(a.x - from.x - from.width / 2, a.y - from.bottom) > 1 ||
        Math.hypot(b.x - to.x - to.width / 2, b.y - to.y) > 1
      )
        problems.push('Disconnected wire to ' + path.dataset.child)
    }
    const buttons = Array.from(map.querySelectorAll('.tree-footer button,.tree-footer select'))
    if (!coarse) {
      buttons.push(map.querySelector('.tree-root .node-plus'), map.querySelector('.node-fold'))
    }
    const boxes = buttons.map((el) => el.getBoundingClientRect())
    for (const [i, el] of buttons.entries()) {
      const box = boxes[i]
      const text = el.title || el.getAttribute('aria-label') || el.textContent
      if (box.width < (coarse ? 43.9 : 23.9) || box.height < (coarse ? 43.9 : 23.9))
        problems.push('Small target · ' + text + ' · ' + box.width + ' × ' + box.height)
      if (
        el.closest('.tree-footer') &&
        (box.left < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1)
      )
        problems.push('Action outside viewport · ' + text)
      if (el.closest('.tree-node') && box.top < el.closest('.tree-node').getBoundingClientRect().bottom + 2)
        problems.push('Opening a section overlaps ' + text)
      if (
        boxes
          .slice(0, i)
          .some(
            (b) =>
              b.left + 1 < box.right && b.right > box.left + 1 && b.top + 1 < box.bottom && b.bottom > box.top + 1,
          )
      )
        problems.push('Overlapping target · ' + text)
    }
    if (map.scrollWidth > map.clientWidth + 1) problems.push('Overflowed tree frame')
    return {
      problems,
      controls: boxes.map((box) => Math.round(box.height)),
      nodes: map.querySelectorAll('.tree-node').length,
    }
  }, coarse)
  assert.deepEqual(result.problems, [], 'Tree geometry at ' + scale + ' · ' + result.problems.join(', '))
  assert.ok(result.nodes > 1)
  return result
}

// Assert positions in diagram coordinates. Zoom and motion can only change
// the common ancestor. The arrow tip must lie on its own directed path.
export async function inspectGraph(page, coarse = false) {
  const report = await page.locator('.kg-graph').evaluate((graph, coarse) => {
    const problems = []
    const all = (selector) => Array.from(graph.querySelectorAll(selector))
    const world = graph.querySelector('.kg-world')
    const viewport = graph.querySelector('.kg-viewport')
    const pos = new Map(
      all('.kg-point').map((el) => [el.dataset.id, { x: el.offsetLeft + 74, y: el.offsetTop + 22 }]),
    )
    const paths = all('.kg-lines g')
    for (const g of paths) {
      const curve = g.querySelector('.kg-route'),
        arrow = g.querySelector('.kg-arrow')
      const from = pos.get(g.dataset.from),
        to = pos.get(g.dataset.to)
      const length = curve.getTotalLength(),
        point = (n) => curve.getPointAtLength(n)
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
      for (const [node, end] of [
        [from, point(0)],
        [to, point(length)],
      ]) {
        if (Math.abs(dist(node, end) - 23) > 0.1) problems.push(['detached', g.dataset.edge, dist(node, end)])
      }
      const m = arrow.transform.baseVal.consolidate().matrix
      const tip = { x: m.e, y: m.f }
      const { e: ax, f: ay } = arrow.getScreenCTM()
      for (const node of all('.kg-point span,.kg-point i')) {
        const box = node.getBoundingClientRect()
        if (ax >= box.left && ax <= box.right && ay >= box.top && ay <= box.bottom)
          problems.push(['covered arrow', g.dataset.from, g.dataset.to, node.parentElement.dataset.id])
      }
      let best = Infinity,
        at = 0
      for (let n = 0; n < length; n += 0.6) {
        const d = dist(point(n), tip)
        if (d < best) {
          best = d
          at = n
        }
      }
      if (best > 0.4) problems.push(['arrow offset', best])
      const p = point(at - 1),
        q = point(at + 1)
      if ((q.x - p.x) * m.a + (q.y - p.y) * m.b < 1.96) problems.push(['wrong direction', g.dataset.edge])
      for (const label of all('.kg-direct text')) {
        const r = label.getBBox()
        if (tip.x >= r.x - 2 && tip.x <= r.x + r.width + 2 && tip.y >= r.y - 2 && tip.y <= r.y + r.height + 2)
          problems.push(['arrow inside verb', g.dataset.edge, label.textContent])
      }
    }
    const min = coarse ? 43.9 : 23.9
    // At very small overview scales the unscaled picker remains available.
    // Ordinary phone layouts, including the 320px fit, also get direct taps.
    const zoom = new DOMMatrix(getComputedStyle(world).transform).a
    if (coarse && zoom >= 0.5) {
      for (const point of all('.kg-point')) {
        const r = point.getBoundingClientRect()
        const icon = point.querySelector('i').getBoundingClientRect()
        if (r.height < min || r.width < min) problems.push(['small node', point.ariaLabel, r.width, r.height])
        if (Math.abs(icon.top - r.top) > 0.5) problems.push(['moved glyph', point.ariaLabel])
      }
    }
    for (const el of all(
      '.kg-foot button,.kg-caption select,.kg-filters button,.kg-bar button,.kg-search input,.kg-relation',
    )) {
      const r = el.getBoundingClientRect()
      if (r.width < min || r.height < min) problems.push(['target', el.textContent, r.width, r.height])
      if (el.closest('.kg-foot,.kg-bar') && (r.x < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1))
        problems.push(['outside viewport', el.textContent])
    }
    if (viewport.clientHeight < 80 || graph.scrollWidth > graph.clientWidth + 1)
      problems.push(['viewport', viewport.clientHeight, graph.scrollWidth - graph.clientWidth])
    return {
      problems,
      nodes: pos.size,
      edges: paths.length,
      verbs: all('.kg-direct text').map((el) => el.textContent),
      transform: world.style.transform,
    }
  }, coarse)
  assert.deepEqual(report.problems, [], 'Graph geometry · ' + JSON.stringify(report.problems.slice(0, 5)))
  return report
}
