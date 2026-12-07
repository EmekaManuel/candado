/* @ds-bundle: {"format":4,"namespace":"Candado","components":[{"name":"Logo"},{"name":"Icon"},{"name":"Kbd"},{"name":"Button"},{"name":"StatusBadge"},{"name":"ReadinessScore"},{"name":"AuthorityRow"},{"name":"AuthorityCard"},{"name":"SignatureCheck"},{"name":"KeyFingerprint"},{"name":"StepNav"},{"name":"RecoveryCountdown"},{"name":"Banner"},{"name":"AddressInput"},{"name":"TxResult"},{"name":"SiteHeader"},{"name":"SiteFooter"},{"name":"AppShell"},{"name":"CodeBlock"}]} */
(function () {
  var React = window.React;
  var h = React.createElement;

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(' ');
  }
  function short(a, n) {
    if (!a) return '';
    n = n || 4;
    return a.length > n * 2 + 2 ? a.slice(0, n) + '…' + a.slice(-n) : a;
  }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }

  /* 16px-grid stroke icons drawn at 24 viewBox, 1.5 stroke, round caps. */
  var ICONS = {
    lock: ['M6 10.5h12v9.5H6z', 'M8.75 10.5V7.75a3.25 3.25 0 0 1 6.5 0v2.75'],
    unlock: ['M6 10.5h12v9.5H6z', 'M8.75 10.5V7.75a3.25 3.25 0 0 1 6.3-1.1'],
    shield: ['M12 3.5l6.5 2.5v5c0 4.2-2.8 7.6-6.5 9.2-3.7-1.6-6.5-5-6.5-9.2V6L12 3.5z'],
    users: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3.5 19.5a5.5 5.5 0 0 1 11 0', 'M15.5 5.2a3 3 0 0 1 0 5.6', 'M17.5 14a5.5 5.5 0 0 1 3 5.5'],
    help: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M9.75 9.6a2.3 2.3 0 1 1 3.2 2.1c-.6.3-.95.8-.95 1.4v.4', 'M12 16.5h.01'],
    key: ['M8 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M11.5 12h9', 'M18 12v3', 'M15.25 12v2'],
    scan: ['M4.5 8.5v-3a1 1 0 0 1 1-1h3', 'M15.5 4.5h3a1 1 0 0 1 1 1v3', 'M19.5 15.5v3a1 1 0 0 1-1 1h-3', 'M8.5 19.5h-3a1 1 0 0 1-1-1v-3', 'M8 12h8'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M16 16l4 4'],
    copy: ['M9 9h10v10H9z', 'M15 9V5H5v10h4'],
    check: ['M5.5 12.5l4 4 9-9'],
    x: ['M7 7l10 10', 'M17 7L7 17'],
    clock: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M12 7.5V12l3 2'],
    alert: ['M12 4.5l8.5 15h-17L12 4.5z', 'M12 10v4', 'M12 16.75v.01'],
    info: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M12 11v5', 'M12 7.75v.01'],
    arrowRight: ['M5 12h14', 'M13.5 6.5L19 12l-5.5 5.5'],
    chevronRight: ['M10 7l5 5-5 5'],
    upload: ['M12 15.5V5', 'M7.5 9.5L12 5l4.5 4.5', 'M5 15v3.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V15'],
    coins: ['M9 10.5c2.8 0 5-1 5-2.25S11.8 6 9 6 4 7 4 8.25s2.2 2.25 5 2.25z', 'M4 8.25v6.5C4 16 6.2 17 9 17s5-1 5-2.25v-6.5', 'M14 11.5c2.8 0 5 1 5 2.25v3.5c0 1.25-2.2 2.25-5 2.25'],
    refresh: ['M19.5 11a7.5 7.5 0 0 0-13.7-4L4.5 8.5', 'M4.5 4.5v4h4', 'M4.5 13a7.5 7.5 0 0 0 13.7 4l1.3-1.5', 'M19.5 19.5v-4h-4'],
    external: ['M13.5 4.5h6v6', 'M19.5 4.5L11 13', 'M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10'],
    code: ['M8.5 7.5L4 12l4.5 4.5', 'M15.5 7.5L20 12l-4.5 4.5', 'M13.5 5.5l-3 13'],
    github: ['M9 19.5c-4 1.2-4-2-5.5-2.5', 'M15 21.5v-3.2c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.7 4.7 0 0 0-1.3-3.2 4.4 4.4 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 3.6 5.4 3.9 5.4 3.9a4.4 4.4 0 0 0-.1 3.2A4.7 4.7 0 0 0 4 10.3c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2v3.2'],
    lattice: ['M4.5 4.5h15v15h-15z', 'M4.5 9.5h15', 'M4.5 14.5h15', 'M9.5 4.5v15', 'M14.5 4.5v15'],
    dot: ['M12 11.5v1']
  };

  function Icon(p) {
    var paths = ICONS[p.name] || ICONS.dot;
    var s = p.size || 16;
    return h('svg', {
      className: cx('cd-icon', p.className), width: s, height: s, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', strokeWidth: p.strokeWidth || 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      role: p.label ? 'img' : undefined, 'aria-label': p.label, 'aria-hidden': p.label ? undefined : true
    }, paths.map(function (d, i) { return h('path', { key: i, d: d }); }));
  }

  /* The mark: a shackle over a 3x3 grid of squares; the centre square is lit (the second lock). */
  function Mark(p) {
    var s = p.size || 24;
    var cells = [];
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
      var lit = r === 1 && c === 1;
      cells.push(h('rect', { key: r + '-' + c, className: lit ? 'cd-mark-lit' : 'cd-mark-cell', x: 3 + c * 6.2, y: 11.2 + r * 5, width: 5.4, height: 4.2, rx: 1 }));
    }
    return h('svg', { className: 'cd-mark', width: s, height: s, viewBox: '0 0 24 26', 'aria-hidden': true },
      h('path', { className: 'cd-mark-shackle', d: 'M7.5 10.2V7.5a4.5 4.5 0 0 1 9 0v2.7' }), cells);
  }

  function Logo(p) {
    var s = p.size || 24;
    return h('span', { className: cx('cd-logo', p.className) },
      h(Mark, { size: s }),
      p.wordmark === false ? h('span', { className: 'cd-sr' }, 'Candado') : h('span', { className: 'cd-logo-word', style: { fontSize: Math.round(s * 0.75) + 'px' } }, 'candado'));
  }

  function Kbd(p) { return h('kbd', { className: cx('cd-kbd', p.className) }, p.children); }

  function Button(p) {
    var v = p.variant || 'primary';
    var sz = p.size || 'lg';
    return h('button', {
      type: p.type || 'button',
      className: cx('cd-btn', 'cd-btn-' + v, 'cd-btn-' + sz, p.block && 'cd-btn-block', p.className),
      disabled: p.disabled || p.loading, onClick: p.onClick, 'aria-busy': p.loading ? true : undefined
    },
      p.loading ? h('span', { className: 'cd-spin', 'aria-hidden': true }) : (p.icon ? h(Icon, { name: p.icon, size: 15 }) : null),
      h('span', null, p.children),
      p.kbd ? h(Kbd, { className: 'cd-btn-kbd' }, p.kbd) : null);
  }

  var STATUS = {
    exposed: { icon: 'unlock', label: 'Quantum-exposed' },
    partial: { icon: 'users', label: 'Partly exposed' },
    locked: { icon: 'lock', label: 'Quantum-locked' },
    immutable: { icon: 'shield', label: 'Immutable' },
    unknown: { icon: 'help', label: 'Unknown' }
  };

  function StatusBadge(p) {
    var st = p.status || 'unknown';
    var s = STATUS[st] || STATUS.unknown;
    return h('span', { className: cx('cd-badge', 'cd-tone-' + st, p.size === 'lg' && 'cd-badge-lg', p.className) },
      h(Icon, { name: s.icon, size: p.size === 'lg' ? 14 : 12, strokeWidth: 1.9 }), p.label || s.label);
  }

  function scoreTone(n) { return n >= 80 ? 'locked' : n >= 40 ? 'partial' : 'exposed'; }

  function ReadinessScore(p) {
    var n = Math.max(0, Math.min(100, Math.round(p.score || 0)));
    var tone = scoreTone(n);
    var word = tone === 'locked' ? 'Quantum-ready' : tone === 'partial' ? 'Partly ready' : 'Not ready';
    var ticks = [];
    for (var i = 0; i < 40; i++) ticks.push(h('span', { key: i, className: (i + 0.5) / 40 * 100 <= n ? 'on' : '' }));
    return h('div', { className: cx('cd-score', 'cd-tone-' + tone, p.className) },
      h('div', { className: 'cd-score-head' },
        h('span', { className: 'cd-eyebrow' }, p.label || 'Quantum readiness'),
        h('span', { className: 'cd-score-word' }, h(Icon, { name: STATUS[tone].icon, size: 14, strokeWidth: 1.9 }), word)),
      h('div', { className: 'cd-score-num' }, n, h('span', null, '/100')),
      h('div', { className: 'cd-ticks', role: 'meter', 'aria-valuenow': n, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Quantum readiness' }, ticks),
      p.summary ? h('p', { className: 'cd-body-sm cd-muted cd-flush' }, p.summary) : null);
  }

  function KeyFingerprint(p) {
    var copied = React.useState(false);
    function copy() {
      try { navigator.clipboard.writeText(p.value); } catch (e) { /* clipboard may be blocked in previews */ }
      copied[1](true);
      setTimeout(function () { copied[1](false); }, 1200);
    }
    return h('div', { className: cx('cd-fp', p.inline && 'cd-fp-inline', p.className) },
      p.label ? h('span', { className: 'cd-label' }, p.label) : null,
      h('div', { className: 'cd-fp-row' },
        p.scheme ? h('span', { className: 'cd-chip' }, p.scheme) : null,
        h('code', { className: 'cd-mono cd-grow', title: p.value }, p.full ? p.value : short(p.value, 6)),
        h('button', { type: 'button', className: 'cd-iconbtn', onClick: copy, 'aria-label': copied[0] ? 'Copied' : 'Copy ' + (p.label || 'value') },
          h(Icon, { name: copied[0] ? 'check' : 'copy', size: 14 }))));
  }

  function StatusTile(p) {
    var s = STATUS[p.status] || STATUS.unknown;
    return h('span', { className: cx('cd-tile', 'cd-tone-' + (p.status || 'unknown')) }, h(Icon, { name: s.icon, size: 16, strokeWidth: 1.8 }));
  }

  /* Dense list row for scan results (Linear-style). */
  function AuthorityRow(p) {
    return h('div', { className: cx('cd-arow', p.className) },
      h(StatusTile, { status: p.status }),
      h('div', { className: 'cd-arow-main' },
        h('div', { className: 'cd-arow-title' }, p.kind || 'Upgrade authority', p.title ? h('span', { className: 'cd-muted' }, ' · ' + p.title) : null),
        p.reason ? h('div', { className: 'cd-body-sm cd-muted' }, p.reason) : null),
      p.address ? h('code', { className: 'cd-mono cd-muted cd-arow-addr', title: p.address }, short(p.address, 4)) : null,
      h(StatusBadge, { status: p.status }),
      p.action ? h('div', { className: 'cd-arow-action' }, p.action) : h('span', { className: 'cd-arow-chev' }, h(Icon, { name: 'chevronRight', size: 16 })));
  }

  function AuthorityCard(p) {
    return h('article', { className: cx('cd-panel', 'cd-acard', p.className) },
      h('div', { className: 'cd-acard-head' },
        h(StatusTile, { status: p.status }),
        h('div', { className: 'cd-grow' },
          h('div', { className: 'cd-label' }, p.kind || 'Upgrade authority'),
          p.title ? h('div', { className: 'cd-title' }, p.title) : null),
        h(StatusBadge, { status: p.status })),
      p.address ? h(KeyFingerprint, { value: p.address, scheme: p.scheme }) : null,
      p.reason ? h('p', { className: 'cd-body cd-flush' }, p.reason) : null,
      (p.next || p.action) ? h('div', { className: 'cd-acard-foot' },
        p.next ? h('p', { className: 'cd-next cd-flush' }, h(Icon, { name: 'arrowRight', size: 14 }), p.next) : h('span'),
        p.action || null) : null);
  }

  var SIG_STATE = {
    verified: { icon: 'check', word: 'Verified onchain', tone: 'locked' },
    pending: { icon: 'clock', word: 'Waiting', tone: 'partial' },
    failed: { icon: 'x', word: 'Rejected', tone: 'exposed' },
    missing: { icon: 'x', word: 'Missing', tone: 'exposed' }
  };

  function SignatureCheck(p) {
    var rows = p.rows || [];
    return h('div', { className: cx('cd-panel', 'cd-sig', p.className) },
      h('div', { className: 'cd-sig-head' },
        h('span', { className: 'cd-title' }, p.title || 'Signatures'),
        p.cu ? h('span', { className: 'cd-mono cd-muted' }, fmt(p.cu) + ' CU') : null),
      h('ol', { className: 'cd-timeline' }, rows.map(function (r, i) {
        var st = SIG_STATE[r.state] || SIG_STATE.pending;
        return h('li', { key: i, className: cx('cd-tl', 'cd-tone-' + st.tone) },
          h('span', { className: 'cd-tl-dot' }, h(Icon, { name: st.icon, size: 12, strokeWidth: 2.4 })),
          h('div', { className: 'cd-grow' },
            h('div', { className: 'cd-tl-name' }, h('span', { className: 'cd-mono' }, r.scheme), r.role ? h('span', { className: 'cd-muted' }, r.role) : null),
            r.detail ? h('div', { className: 'cd-body-sm cd-muted' }, r.detail) : null),
          h('span', { className: 'cd-tl-word' }, st.word));
      })));
  }

  function StepNav(p) {
    var steps = p.steps || ['Scan', 'Lock', 'Use', 'Recover'];
    var cur = p.current || 0;
    return h('nav', { className: cx('cd-steps', p.className), 'aria-label': 'Progress' },
      h('ol', null, steps.map(function (s, i) {
        var state = i < cur ? 'done' : i === cur ? 'current' : 'todo';
        return h('li', { key: s, className: 'cd-step cd-step-' + state, 'aria-current': state === 'current' ? 'step' : undefined },
          h('span', { className: 'cd-step-num' }, state === 'done' ? h(Icon, { name: 'check', size: 12, strokeWidth: 2.4 }) : '0' + (i + 1)),
          h('span', { className: 'cd-step-name' }, s));
      })));
  }

  function mmss(s) {
    s = Math.max(0, Math.round(s));
    var hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    var pad = function (v) { return (v < 10 ? '0' : '') + v; };
    return (hh ? hh + ':' + pad(m) : pad(m)) + ':' + pad(x);
  }

  function RecoveryCountdown(p) {
    var left = p.secondsLeft || 0, total = p.totalSeconds || 1;
    var ready = left <= 0;
    var pct = Math.min(100, Math.max(0, 100 * (1 - left / total)));
    return h('section', { className: cx('cd-panel', 'cd-recovery', ready ? 'cd-tone-locked' : 'cd-tone-partial', p.className) },
      h('div', { className: 'cd-recovery-head' },
        h('span', { className: 'cd-eyebrow' }, 'Recovery'),
        h('span', { className: 'cd-score-word' }, h(Icon, { name: ready ? 'check' : 'clock', size: 14, strokeWidth: 1.9 }), ready ? 'Ready to complete' : 'Waiting out the delay'),
        p.demo ? h('span', { className: 'cd-chip' }, 'demo delay') : null),
      h('div', { className: 'cd-recovery-time' }, mmss(left)),
      h('div', { className: 'cd-meter', role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Recovery delay elapsed' },
        h('span', { style: { width: pct + '%' } })),
      h('p', { className: 'cd-body cd-flush' }, ready
        ? 'The delay has passed. Anyone can now complete the recovery.'
        : 'Started with the Falcon key alone. The current owner can cancel until the timer ends.'),
      p.newOwner ? h(KeyFingerprint, { label: 'New owner', value: p.newOwner, scheme: 'Ed25519' }) : null,
      h('div', { className: 'cd-row' },
        ready
          ? h(Button, { variant: 'primary', icon: 'key', onClick: p.onComplete }, 'Complete recovery')
          : h(Button, { variant: 'secondary', icon: 'x', onClick: p.onCancel }, 'Cancel recovery')));
  }

  var BANNER = { info: ['info', 'immutable'], success: ['check', 'locked'], warning: ['alert', 'partial'], danger: ['alert', 'exposed'] };

  function Banner(p) {
    var t = BANNER[p.tone || 'info'] || BANNER.info;
    return h('div', { className: cx('cd-banner', 'cd-tone-' + t[1], p.className), role: p.tone === 'danger' ? 'alert' : 'status' },
      h('span', { className: 'cd-banner-icon' }, h(Icon, { name: t[0], size: 15, strokeWidth: 1.9 })),
      h('div', { className: 'cd-grow' },
        p.title ? h('span', { className: 'cd-banner-title' }, p.title) : null,
        p.children ? h('span', { className: 'cd-banner-body' }, p.children) : null),
      p.action || null);
  }

  function AddressInput(p) {
    var id = p.id || 'cd-address';
    return h('div', { className: cx('cd-field', p.className) },
      p.label === false ? null : h('label', { className: 'cd-label', htmlFor: id }, p.label || 'Program, mint or wallet'),
      h('div', { className: cx('cd-cmd', p.error && 'cd-cmd-error') },
        h(Icon, { name: 'search', size: 16, className: 'cd-muted' }),
        h('input', { id: id, className: 'cd-mono', value: p.value, defaultValue: p.value == null ? p.defaultValue : undefined, onChange: p.onChange, placeholder: 'Paste a Solana address', spellCheck: false, autoComplete: 'off', 'aria-invalid': p.error ? true : undefined }),
        p.network ? h('span', { className: 'cd-net' }, h('i', null), p.network) : null,
        h(Button, { variant: 'primary', size: 'md', onClick: p.onScan, kbd: '↵' }, p.buttonLabel || 'Scan')),
      p.error ? h('p', { className: 'cd-error cd-flush' }, h(Icon, { name: 'alert', size: 13, strokeWidth: 1.9 }), p.error)
        : p.hint ? h('p', { className: 'cd-body-sm cd-muted cd-flush' }, p.hint) : null);
  }

  function TxResult(p) {
    var ok = p.ok !== false;
    return h('div', { className: cx('cd-tx', ok ? 'cd-tone-locked' : 'cd-tone-exposed', p.className) },
      h('span', { className: 'cd-tl-dot' }, h(Icon, { name: ok ? 'check' : 'x', size: 12, strokeWidth: 2.4 })),
      h('div', { className: 'cd-grow' },
        h('div', { className: 'cd-tx-title' }, p.title || (ok ? 'Confirmed' : 'Rejected onchain')),
        p.detail ? h('div', { className: 'cd-body-sm cd-muted' }, p.detail) : null),
      p.cu ? h('span', { className: 'cd-mono cd-muted' }, fmt(p.cu) + ' CU') : null,
      p.signature ? h('a', { className: 'cd-link cd-mono', href: p.href || '#', target: '_blank', rel: 'noreferrer' },
        short(p.signature, 4), h(Icon, { name: 'external', size: 13 })) : null);
  }


  /* Marketing site header: logo, links, SDK and Launch app. */
  function SiteHeader(p) {
    var links = p.links || ['Product', 'How it works', 'Security', 'Developers', 'Docs'];
    return h('header', { className: cx('cd-site-head', p.className) },
      h('div', { className: 'cd-site-in' },
        h(Logo, { size: 22 }),
        h('nav', { className: 'cd-site-links', 'aria-label': 'Main' }, links.map(function (l) { return h('a', { key: l, href: '#' }, l); })),
        h('div', { className: 'cd-row cd-site-actions' },
          h(Button, { variant: 'secondary', size: 'md', icon: 'code' }, p.sdkCta || 'Get the SDK'),
          h(Button, { size: 'md', kbd: p.kbd }, p.cta || 'Launch app'))));
  }

  /* Marketing site footer: brand, GitHub, link columns, status and fine print. */
  function SiteFooter(p) {
    var cols = p.columns || [
      ['Product', ['Scan', 'Lock', 'Use', 'Recover', 'Changelog']],
      ['Developers', ['Docs', 'TypeScript SDK', 'CLI', 'Message format', 'Program on devnet']],
      ['Security', ['Threat model', 'Cryptography', 'Disclosure', 'Audit status']],
      ['Project', ['GitHub repository', 'Releases', 'X', 'Quantum Solana hackathon', 'Credits']]
    ];
    return h('footer', { className: cx('cd-site-foot', p.className) },
      h('div', { className: 'cd-site-in cd-foot-grid' },
        h('div', { className: 'cd-foot-brand' },
          h(Logo, { size: 22 }),
          h('p', { className: 'cd-body-sm cd-muted cd-flush' }, 'A quantum padlock for the keys that control Solana protocols.'),
          h('span', { className: 'cd-net' }, h('i'), 'Devnet program live'),
          h('a', { className: 'cd-foot-gh', href: p.github || '#' }, h(Icon, { name: 'github', size: 16 }), 'Star on GitHub', h(Icon, { name: 'arrowRight', size: 14 }))),
        cols.map(function (c) {
          return h('div', { key: c[0], className: 'cd-foot-col' },
            h('span', { className: 'cd-eyebrow' }, c[0]),
            c[1].map(function (l) { return h('a', { key: l, href: '#' }, l); }));
        })),
      h('div', { className: 'cd-site-in cd-foot-base' },
        h('span', null, '© 2026 Candado. MIT licensed.'),
        h('span', null, 'Devnet only. Unaudited. Falcon-512 verification by solana_falcon512 (Blueshift); signing by PQClean.')));
  }

  var NAV = [['scan', 'Scan', 'search'], ['lock', 'Lock', 'lock'], ['use', 'Use', 'upload'], ['recover', 'Recover', 'key'], ['vaults', 'Vaults', 'lattice'], ['activity', 'Activity', 'clock']];

  /* App frame: sidebar navigation + top bar with breadcrumb, search, network and wallet. */
  function AppShell(p) {
    return h('div', { className: cx('cd-app', p.className) },
      h('aside', { className: 'cd-side' },
        h('div', { className: 'cd-side-top' }, h(Logo, { size: 20 })),
        h('button', { type: 'button', className: 'cd-side-search' }, h(Icon, { name: 'search', size: 14 }), h('span', { className: 'cd-grow' }, 'Scan an address'), h(Kbd, null, '⌘K')),
        h('nav', { className: 'cd-side-nav', 'aria-label': 'App' },
          h('span', { className: 'cd-eyebrow cd-side-label' }, 'Workflow'),
          NAV.slice(0, 4).map(function (n) {
            return h('a', { key: n[0], href: '#', className: p.active === n[0] ? 'on' : '', 'aria-current': p.active === n[0] ? 'page' : undefined }, h(Icon, { name: n[2], size: 15 }), n[1]);
          }),
          h('span', { className: 'cd-eyebrow cd-side-label' }, 'Manage'),
          NAV.slice(4).map(function (n) {
            return h('a', { key: n[0], href: '#', className: p.active === n[0] ? 'on' : '', 'aria-current': p.active === n[0] ? 'page' : undefined }, h(Icon, { name: n[2], size: 15 }), n[1]);
          })),
        h('div', { className: 'cd-side-foot' },
          h('a', { href: '#' }, h(Icon, { name: 'external', size: 14 }), 'Docs'),
          h('span', { className: 'cd-net' }, h('i'), 'devnet'))),
      h('div', { className: 'cd-main' },
        h('div', { className: 'cd-topbar' },
          h('div', { className: 'cd-crumbs' }, (p.crumbs || ['Scan']).map(function (c, i, a) {
            return h(React.Fragment, { key: i }, i ? h('span', { className: 'cd-muted' }, '/') : null, h('span', { className: i === a.length - 1 ? '' : 'cd-muted' }, c));
          })),
          h('div', { className: 'cd-row' },
            p.topRight || null,
            h(Button, { variant: 'secondary', size: 'md' }, h('span', { className: 'cd-mono' }, p.wallet || '9xQe…VFin')))),
        h('div', { className: 'cd-page' }, p.children)));
  }

  /* Code sample with a filename tab and copy button. Pass pre-highlighted children or plain code. */
  function CodeBlock(p) {
    return h('div', { className: cx('cd-code', p.className) },
      h('div', { className: 'cd-code-head' },
        h('span', { className: 'cd-mono' }, p.filename || 'example.ts'),
        h('button', { type: 'button', className: 'cd-iconbtn', 'aria-label': 'Copy code' }, h(Icon, { name: 'copy', size: 14 }))),
      h('pre', null, h('code', null, p.children || p.code)));
  }

  window.Candado = {
    Logo: Logo, Icon: Icon, Kbd: Kbd, Button: Button, StatusBadge: StatusBadge, ReadinessScore: ReadinessScore,
    AuthorityRow: AuthorityRow, AuthorityCard: AuthorityCard, SignatureCheck: SignatureCheck, KeyFingerprint: KeyFingerprint,
    StepNav: StepNav, RecoveryCountdown: RecoveryCountdown, Banner: Banner, AddressInput: AddressInput, TxResult: TxResult,
    SiteHeader: SiteHeader, SiteFooter: SiteFooter, AppShell: AppShell, CodeBlock: CodeBlock
  };
})();
