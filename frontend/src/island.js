/**
 * A Dynamic Island style status pill for the viewer, in plain JavaScript.
 *
 *   island.loading('Loading earthquakes')
 *   island.done('30,447 events', { title: 'Journeau et al. 2026', value: '30,447', unit: 'events' })
 *   island.fail('Could not load earthquakes')
 *
 * Hover or focus the pill to expand it when the activity has detail.
 *
 * The spring solver, the continuous corner path, the sizes and the spring and crossfade settings are adapted from
 * islandcn (https://github.com/opencoredev/islandcn), which measured them on the iPhone simulator.
 *
 * MIT License. Copyright (c) 2026 Leo.
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 * rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright
 * notice and this permission notice shall be included in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 * WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

// Sizes in CSS px, from islandcn's metrics (iPhone 18 Pro).
const SIZE = {
    top: 13.91,
    idle: { w: 94.85, h: 36.84 },
    compactH: 36.85,
    expanded: { maxW: 374.34, sideInset: 13.83, minH: 84, maxH: 180, radius: 47.9 },
    smoothing: 0.72,
};

// Springs in SwiftUI units: response is seconds per undamped oscillation, dampingFraction below 1 overshoots.
const SPRING = {
    appear: { response: 0.483, dampingFraction: 0.62 },
    resize: { response: 0.5, dampingFraction: 0.82 },
    expandW: { response: 0.517, dampingFraction: 0.824 },
    expandH: { response: 0.497, dampingFraction: 0.825 },
    collapse: { response: 0.479, dampingFraction: 0.894 },
    dismiss: { response: 0.432, dampingFraction: 1.019 },
    calm: { response: 0.25, dampingFraction: 1 },
};

// Content crossfades: the leaving layer blurs out on `exit` while the arriving one sharpens on `enter`.
const FADE = {
    appear: { enter: { response: 0.3, dampingFraction: 1, delay: 0.12 }, exit: { response: 0.12, dampingFraction: 1 }, blur: 14, scale: 0.95 },
    resize: { enter: { response: 0.3, dampingFraction: 1, delay: 0.08 }, exit: { response: 0.16, dampingFraction: 1 }, blur: 5.5, enterBlur: 8, scale: 0.85 },
    expand: { enter: { response: 0.3, dampingFraction: 1, delay: 0.07 }, exit: { response: 0.24, dampingFraction: 1, delay: 0.01 }, blur: 9.5, scale: 0.9 },
    collapse: { enter: { response: 0.5, dampingFraction: 1, delay: 0.2 }, exit: { response: 0.22, dampingFraction: 1 }, blur: 9.5, scale: 0.9 },
    dismiss: { enter: { response: 0.2, dampingFraction: 1 }, exit: { response: 0.2, dampingFraction: 1 }, blur: 14, scale: 0.9 },
};

/** Displacement and velocity t seconds after release from x0 with velocity v0. Closed form, so any frame is exact. */
export function solveSpring(config, x0, v0, t) {
    const w0 = (2 * Math.PI) / Math.max(config.response, 1e-4);
    const zeta = Math.max(config.dampingFraction, 0);
    if (t <= 0) return { x: x0, v: v0 };
    if (zeta < 1) {
        const wd = w0 * Math.sqrt(1 - zeta * zeta);
        const decay = Math.exp(-zeta * w0 * t);
        const b = (v0 + zeta * w0 * x0) / wd;
        const cos = Math.cos(wd * t);
        const sin = Math.sin(wd * t);
        return { x: decay * (x0 * cos + b * sin), v: decay * (-zeta * w0 * (x0 * cos + b * sin) + (-x0 * wd * sin + b * wd * cos)) };
    }
    if (zeta === 1) {
        const decay = Math.exp(-w0 * t);
        const b = v0 + w0 * x0;
        return { x: decay * (x0 + b * t), v: decay * (b - w0 * (x0 + b * t)) };
    }
    const root = Math.sqrt(zeta * zeta - 1);
    const r1 = -w0 * (zeta - root);
    const r2 = -w0 * (zeta + root);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    return { x: c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t), v: c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t) };
}

const fmt = (n) => (Math.round(n * 1000) / 1000).toString();

// One side of a continuous corner: where the curve leaves the edge and how it eases into the arc.
function edgeEase(r, smoothing, room) {
    const s = Math.max(0, Math.min(smoothing, room / r - 1));
    const angle = (Math.PI / 4) * s;
    const p = (1 + s) * r;
    const along = r * (1 - Math.sin(angle));
    const across = r * (1 - Math.cos(angle));
    const b = Math.max(0, (p - r * Math.tan(angle / 2) * Math.cos(angle) - along) / 3);
    return { p, a: 2 * b, b, along, across };
}

/** A rectangle with Apple's continuous corners: an arc in the middle with eased shoulders on each side. */
export function continuousRectPath(width, height, radius, smoothing = SIZE.smoothing) {
    const w = Math.max(0, width);
    const h = Math.max(0, height);
    if (w === 0 || h === 0) return '';
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    if (r < 1e-3) return `M 0 0 H ${fmt(w)} V ${fmt(h)} H 0 Z`;
    const across = edgeEase(r, smoothing, w / 2);
    const down = edgeEase(r, smoothing, h / 2);
    const pt = (k, u, du, v, dv) => `${fmt(k.x + u.x * du + v.x * dv)} ${fmt(k.y + u.y * du + v.y * dv)}`;
    // u points back along the edge the path arrives on, v along the edge it leaves on.
    const corner = (k, u, v, inc, out) =>
        `L ${pt(k, u, inc.p, v, 0)} ` +
        `C ${pt(k, u, inc.p - inc.a, v, 0)} ${pt(k, u, inc.p - inc.a - inc.b, v, 0)} ${pt(k, u, inc.along, v, inc.across)} ` +
        `A ${fmt(r)} ${fmt(r)} 0 0 1 ${pt(k, v, out.along, u, out.across)} ` +
        `C ${pt(k, v, out.p - out.a - out.b, u, 0)} ${pt(k, v, out.p - out.a, u, 0)} ${pt(k, v, out.p, u, 0)} `;
    return (
        `M ${fmt(across.p)} 0 ` +
        corner({ x: w, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, across, down) +
        corner({ x: w, y: h }, { x: 0, y: -1 }, { x: -1, y: 0 }, down, across) +
        corner({ x: 0, y: h }, { x: 1, y: 0 }, { x: 0, y: -1 }, across, down) +
        corner({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }, down, across) +
        'Z'
    );
}

/** A value that moves to its target on a spring and keeps its velocity when retargeted mid-flight. */
class Spring {
    constructor(value) { this.to = value; this.x0 = 0; this.v0 = 0; this.t0 = 0; this.config = SPRING.calm; }
    at(t) {
        const s = solveSpring(this.config, this.x0, this.v0, t - this.t0);
        return { value: this.to + s.x, velocity: s.v };
    }
    set(to, config, t, delay = 0) {
        const now = this.at(t);
        this.x0 = now.value - to; this.v0 = now.velocity; this.to = to; this.config = config; this.t0 = t + delay;
    }
    jump(value) { this.to = value; this.x0 = 0; this.v0 = 0; }
    settled(t) { const s = this.at(t); return Math.abs(s.value - this.to) < 0.01 && Math.abs(s.velocity) < 0.05; }
}

const CSS = `
.eq-island { position: absolute; top: ${SIZE.top}px; left: 0; right: 0; height: 0; z-index: 900; pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif; color: #fff; }
.eq-island-body { position: absolute; top: 0; pointer-events: auto; outline: none; -webkit-tap-highlight-color: transparent; }
.eq-island-body > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible;
  filter: drop-shadow(0 6px 16px rgba(0, 0, 0, 0.28)); }
.eq-island-body:focus-visible > svg path { stroke: #0a84ff; stroke-width: 2; }
.eq-island-clip { position: absolute; inset: 0; }
.eq-island-layer { position: absolute; left: 50%; top: 0; will-change: opacity, filter, transform; }
.eq-island-compact { height: ${SIZE.compactH}px; display: flex; align-items: center; gap: 8px; padding: 0 14px 0 7.4px;
  width: max-content; white-space: nowrap; font-size: 14.5px; font-weight: 600; letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums; }
.eq-island-expanded { box-sizing: border-box; padding: 18.18px 18.5px 18.35px; display: grid; gap: 10px; }
.eq-island-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.eq-island-title { font-size: 14.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.eq-island-value { font-size: 30px; font-weight: 700; letter-spacing: -0.02em; line-height: 1; font-variant-numeric: tabular-nums; }
.eq-island-unit, .eq-island-note { color: rgba(235, 235, 245, 0.62); font-size: 13.5px; font-weight: 500; }
.eq-island-icon { width: 22px; height: 22px; flex: none; }
.eq-island-spin { animation: eq-island-spin 0.9s linear infinite; transform-origin: 50% 50%; }
@keyframes eq-island-spin { to { transform: rotate(360deg); } }
.eq-island-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
/* The old overlay stays as an invisible shield, so the map cannot be changed mid-load. */
.loading-overlay.island-shield { background: transparent; backdrop-filter: none; cursor: progress; }
.loading-overlay.island-shield .loading-spinner { display: none; }
@media (prefers-reduced-motion: reduce) { .eq-island-spin { animation-duration: 2.4s; } }
`;

const ICON = {
    spinner: '<svg class="eq-island-icon eq-island-spin" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2.6"/><path d="M11 3a8 8 0 0 1 8 8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
    check: '<svg class="eq-island-icon" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="#30d158"/><path d="M6.4 11.4l3.1 3.1 6.1-6.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    error: '<svg class="eq-island-icon" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="#ff453a"/><path d="M11 5.8v6.4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="11" cy="15.8" r="1.4" fill="#fff"/></svg>',
};

const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};
const now = () => performance.now() / 1000;

class Island {
    constructor() {
        this.mode = 'hidden';          // hidden | compact | expanded
        this.activity = null;
        this.layers = [];              // { node, presence: Spring, fade, leaving }
        this.w = new Spring(SIZE.idle.w);
        this.h = new Spring(SIZE.idle.h);
        this.r = new Spring(SIZE.idle.h / 2);
        this.visible = new Spring(0);
        this.frame = 0;
        this.timer = 0;
        this.hovered = false;
        this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    }

    mount() {
        if (this.root) return;
        document.head.appendChild(el('style')).textContent = CSS;
        // Sit at the top of the map when there is one, else at the top of the window.
        const host = document.getElementById('map-wrapper') || document.body;
        this.root = el('div', 'eq-island');
        if (host === document.body) this.root.style.position = 'fixed';
        this.body = el('div', 'eq-island-body');
        this.body.innerHTML = '<svg aria-hidden="true"><path fill="#000"/></svg>';
        this.path = this.body.querySelector('path');
        this.clip = this.body.appendChild(el('div', 'eq-island-clip'));
        this.status = el('span', 'eq-island-sr');
        this.status.setAttribute('role', 'status');
        this.root.append(this.body, this.status);
        host.appendChild(this.root);
        const hover = (on) => () => { this.hovered = on; on ? this.expand() : this.collapse(); };
        this.body.addEventListener('pointerenter', hover(true));
        this.body.addEventListener('pointerleave', hover(false));
        this.body.addEventListener('focus', hover(true));
        this.body.addEventListener('blur', hover(false));
        this.draw(now());
    }

    spring(name) { return this.reduced ? SPRING.calm : SPRING[name]; }

    /** Show an activity: { icon, text, detail?: { title, value, unit, note } }. */
    show(activity, hold = 0) {
        this.mount();
        clearTimeout(this.timer);
        const same = this.activity && this.activity.icon === activity.icon && this.activity.text === activity.text;
        this.activity = activity;
        this.status.textContent = activity.text;
        this.body.tabIndex = activity.detail ? 0 : -1;
        if (!same || this.mode === 'hidden') {
            const t = now();
            const appearing = this.mode === 'hidden';
            if (appearing) {
                // Come out of the resting pill, as the phone's island does.
                this.w.jump(SIZE.idle.w); this.h.jump(SIZE.idle.h); this.r.jump(SIZE.idle.h / 2);
                this.visible.set(1, SPRING.calm, t);
            }
            const expanded = this.mode === 'expanded' && activity.detail;
            this.mode = expanded ? 'expanded' : 'compact';
            this.swap(expanded ? this.expandedLayer() : this.compactLayer(), appearing ? 'appear' : 'resize', t);
        }
        if (hold) this.timer = setTimeout(() => { if (this.hovered) this.show(this.activity, hold); else this.hide(); }, hold);
    }

    expand() {
        if (this.mode !== 'compact' || !this.activity?.detail) return;
        this.mode = 'expanded';
        this.swap(this.expandedLayer(), 'expand', now());
    }

    collapse() {
        if (this.mode !== 'expanded') return;
        this.mode = 'compact';
        this.swap(this.compactLayer(), 'collapse', now());
    }

    hide() {
        if (this.mode === 'hidden') return;
        clearTimeout(this.timer);
        const t = now();
        this.mode = 'hidden';
        this.activity = null;
        this.leave(FADE.dismiss, t);
        this.w.set(SIZE.idle.w, this.spring('dismiss'), t);
        this.h.set(SIZE.idle.h, this.spring('dismiss'), t);
        this.r.set(SIZE.idle.h / 2, this.spring('dismiss'), t);
        this.visible.set(0, SPRING.calm, t, 0.18);
        this.run();
    }

    compactLayer() {
        const node = el('div', 'eq-island-layer eq-island-compact');
        node.innerHTML = ICON[this.activity.icon] || '';
        node.appendChild(el('span', '', this.activity.text));
        return node;
    }

    expandedLayer() {
        const d = this.activity.detail;
        const node = el('div', 'eq-island-layer eq-island-expanded');
        const head = node.appendChild(el('div', 'eq-island-row'));
        head.innerHTML = ICON[this.activity.icon] || '';
        head.appendChild(el('span', 'eq-island-title', d.title || this.activity.text));
        if (d.value != null) {
            const row = node.appendChild(el('div', 'eq-island-row'));
            row.style.alignItems = 'baseline';
            row.append(el('span', 'eq-island-value', d.value), el('span', 'eq-island-unit', d.unit || ''));
        }
        if (d.note) node.appendChild(el('div', 'eq-island-note', d.note));
        return node;
    }

    /** Take the layers on show out. */
    leave(fade, t) {
        for (const layer of this.layers) {
            if (layer.leaving) continue;
            layer.leaving = true; layer.fade = fade;
            layer.presence.set(0, this.reduced ? SPRING.calm : fade.exit, t, fade.exit.delay || 0);
        }
    }

    /** Crossfade to a new layer and spring the shape to fit it. */
    swap(node, kind, t) {
        const fade = FADE[kind];
        this.leave(fade, t);
        const expanded = this.mode === 'expanded';
        const room = (this.root.clientWidth || window.innerWidth) - 2 * SIZE.expanded.sideInset;
        if (expanded) node.style.width = `${Math.min(SIZE.expanded.maxW, room)}px`;
        this.clip.appendChild(node);
        const width = Math.max(SIZE.idle.w, Math.min(node.offsetWidth, room));
        const height = expanded ? Math.max(SIZE.expanded.minH, Math.min(node.offsetHeight, SIZE.expanded.maxH)) : SIZE.compactH;
        const presence = new Spring(0);
        presence.set(1, this.reduced ? SPRING.calm : fade.enter, t, fade.enter.delay || 0);
        this.layers.push({ node, presence, fade, leaving: false, width, height });
        const shape = { appear: ['appear', 'appear'], resize: ['resize', 'resize'], expand: ['expandW', 'expandH'], collapse: ['collapse', 'collapse'] }[kind];
        this.w.set(width, this.spring(shape[0]), t);
        this.h.set(height, this.spring(shape[1]), t);
        this.r.set(expanded ? SIZE.expanded.radius : SIZE.compactH / 2, this.spring(shape[1]), t);
        this.run();
    }

    run() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(now()); }); }

    draw(t) {
        const w = Math.max(this.w.at(t).value, 1);
        const h = Math.max(this.h.at(t).value, 1);
        const d = continuousRectPath(w, h, Math.max(this.r.at(t).value, 0));
        const shown = Math.min(1, Math.max(0, this.visible.at(t).value));
        this.body.style.cssText = `width:${fmt(w)}px;height:${fmt(h)}px;left:calc(50% - ${fmt(w / 2)}px);opacity:${fmt(shown)};` +
            `visibility:${shown < 0.005 ? 'hidden' : 'visible'}`;
        this.path.setAttribute('d', d);
        this.clip.style.clipPath = `path('${d}')`;

        let moving = ![this.w, this.h, this.r, this.visible].every((s) => s.settled(t));
        this.layers = this.layers.filter((layer) => {
            const p = Math.min(1, Math.max(0, layer.presence.at(t).value));
            if (layer.leaving && p < 0.004 && layer.presence.settled(t)) { layer.node.remove(); return false; }
            const blur = this.reduced ? 0 : (1 - p) * ((layer.leaving ? layer.fade.blur : layer.fade.enterBlur ?? layer.fade.blur));
            const scale = this.reduced ? 1 : layer.fade.scale + (1 - layer.fade.scale) * p;
            // Centre each layer in the pill as it is now, so content follows the shape while it morphs.
            layer.node.style.transform = `translate(-50%, ${fmt((h - layer.height) / 2)}px) scale(${fmt(scale)})`;
            layer.node.style.opacity = fmt(p);
            layer.node.style.filter = blur > 0.05 ? `blur(${fmt(blur)}px)` : 'none';
            layer.node.style.pointerEvents = layer.leaving ? 'none' : '';
            if (!layer.presence.settled(t)) moving = true;
            return true;
        });
        if (moving) this.run();
    }
}

const instance = new Island();

/** The viewer's status pill. */
export const island = {
    loading: (text, detail) => instance.show({ icon: 'spinner', text, detail }),
    done: (text, detail, hold = 2600) => instance.show({ icon: 'check', text, detail }, hold),
    fail: (text, detail, hold = 5000) => instance.show({ icon: 'error', text, detail }, hold),
    hide: () => instance.hide(),
    /** True while a loading activity is on show. */
    get busy() { return instance.activity?.icon === 'spinner'; },
};
