const fs = require('fs');
const path = require('path');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const css = fs.readFileSync(path.join(__dirname, '..', 'files', 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
  const js = fs.readdirSync(path.join(__dirname, '..', 'files'))
    .filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(__dirname, '..', 'files', name), 'utf8').replace(/\r\n/g, '\n'))
    .join('\n');
  const count = (source, pattern) => (source.match(pattern) || []).length;

  let depth = 0, minimumDepth = 0, quote = '', comment = false;
  for (let i = 0; i < css.length; i++) {
    const char = css[i], next = css[i + 1];
    if (comment) {
      if (char === '*' && next === '/') { comment = false; i++; }
      continue;
    }
    if (!quote && char === '/' && next === '*') { comment = true; i++; continue; }
    if (quote) {
      if (char === '\\') { i++; continue; }
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '{') depth++;
    else if (char === '}') { depth--; minimumDepth = Math.min(minimumDepth, depth); }
  }
  check('CSS braces, comments, and strings are balanced',
    depth === 0 && minimumDepth === 0 && quote === '' && comment === false);

  const definitions = new Set([...css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(match => match[1]));
  const uses = new Set([...css.matchAll(/var\((--[a-zA-Z0-9_-]+)/g)].map(match => match[1]));
  const unresolved = [...uses].filter(name => {
    if (definitions.has(name)) return false;
    if (css.includes(`var(${name},`)) return false;
    return js.includes(`'${name}'`) || js.includes(`"${name}"`) || js.includes(`${name}:`)
      ? false : true;
  });
  check('every custom property is defined, has a fallback, or is supplied by JavaScript',
    unresolved.length === 0);

  const runtimeCss = css.slice(css.indexOf('/* -- ELECTRON OVERLAY TITLEBAR -- */'));
  check('runtime styles do not bypass theme tokens with legacy accent colours',
    !/rgba\(\s*232\s*,\s*168\s*,\s*56|rgba\(\s*154\s*,\s*85\s*,\s*0|#e8a838\b|#9a5500\b/i.test(runtimeCss));
  check('runtime warning styles do not bypass accessible warning tokens',
    !/rgba\(\s*220\s*,\s*60\s*,\s*60|#f0857a\b|#b71c1c\b/i.test(runtimeCss));

  check('all four theme combinations define their semantic palettes',
    css.includes('body.light-theme {')
      && css.includes('body.colour-blind-mode {')
      && css.includes('body.light-theme.colour-blind-mode {'));
  check('motion and high-contrast operating-system preferences are supported',
    css.includes('@media (prefers-reduced-motion: reduce)')
      && css.includes('@media (prefers-contrast: more)'));

  const rangeRule = (css.match(/\.priority-range-pill select \{([\s\S]*?)\}/) || [])[1] || '';
  const focusRule = (css.match(/\.colony-focus-pill select \{([\s\S]*?)\}/) || [])[1] || '';
  check('priority toolbar selects own one non-repeating arrow without a background shorthand',
    [rangeRule, focusRule].every(rule => rule.includes('background-image:')
      && rule.includes('background-repeat: no-repeat') && !/\bbackground\s*:/.test(rule)));
  check('native selects and grouped options are themed explicitly',
    css.includes('color-scheme: dark;') && css.includes('color-scheme: light;')
      && css.includes('.colony-focus-pill select optgroup'));

  const baseCss = css.slice(0, css.indexOf('/* -- RESPONSIVE -- */'));
  check('base logo, section, tab, and root selectors are not duplicated',
    count(baseCss, /^\.logo-area \{/gm) === 1
      && count(baseCss, /^\.logo-title \{/gm) === 1
      && count(baseCss, /^\.section-title \{/gm) === 1
      && count(baseCss, /^\.main-tabs \{/gm) === 1
      && count(baseCss, /^:root \{/gm) === 1);
  check('light-theme component overrides are not duplicated',
    count(baseCss, /^body\.light-theme \.main-tab \{/gm) === 1
      && count(baseCss, /^body\.light-theme \.main-tab\.active \{/gm) === 1
      && count(baseCss, /^body\.light-theme \.pawn-name \{/gm) === 1
      && count(baseCss, /^body\.light-theme \.blueprint-grid \{/gm) === 1);

  const windowStart = css.indexOf('@media (min-width: 551px)');
  const widgetStart = css.indexOf('@media (max-width: 550px)', windowStart);
  const windowCss = css.slice(windowStart, widgetStart);
  check('window breakpoint does not repeat equivalent layout selectors',
    count(windowCss, /^  \.view-container \{/gm) === 1
      && count(windowCss, /^  \.pawn-body \{/gm) === 1
      && count(windowCss, /^  \.table-wrap \{/gm) === 1);
  const widgetCss = css.slice(widgetStart);
  check('widget breakpoint does not repeat equivalent layout selectors',
    count(widgetCss, /^  \.main \{/gm) === 1
      && count(widgetCss, /^  \.td-pawn-name \{/gm) === 1
      && count(widgetCss, /^  \.sched-table-wrap \{/gm) === 1
      && count(widgetCss, /^  \.blueprint-canvas-wrap \{/gm) === 1);
  check('assignment pills use equal global columns while widget mode uses three columns',
    baseCss.includes('grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));')
      && baseCss.includes('.summary-bar > .sum-pill {')
      && baseCss.includes('.summary-bar > .sum-pill[style*="border-style:dashed"] {')
      && widgetCss.includes('grid-template-columns: repeat(3, minmax(0, 1fr));'));
  check('assignment alerts span the full row',
    baseCss.includes('.summary-bar > .sum-pill[style*="border-style:dashed"] {')
      && baseCss.includes('grid-column: 1 / -1;'));
  check('assignment pills are cleanly left aligned with trailing count badges',
    baseCss.includes('justify-content: flex-start;')
      && baseCss.includes('text-align: left;')
      && baseCss.includes('.summary-bar > .sum-pill b {')
      && baseCss.includes('margin-left: auto;'));
  check('priority toolbar controls use structured option and action groups',
    css.includes('.priority-toolbar-options {')
      && css.includes('.priority-toolbar-actions {')
      && css.includes('#view-work #filterTabs .priority-toolbar-options {')
      && css.includes('#view-work #filterTabs .priority-toolbar-actions {'));
  check('full-window priority action buttons fluidly fill one equal row',
    css.includes('.priority-toolbar-actions {\n  grid-template-columns: repeat(3, minmax(0, 1fr));')
      && css.includes('#filterTabs .priority-toolbar-actions .btn {')
      && css.includes('width: 100%;')
      && css.includes('height: 34px;'));

  check('responsive boundaries meet without an uncovered width',
    css.includes('@media (min-width: 551px)') && css.includes('@media (max-width: 550px)'));

  const gearScrollRule = (css.match(/\.gear-table-scroll \{([\s\S]*?)\}/) || [])[1] || '';
  const armouryTableRule = (css.match(/\.armoury-table \{([\s\S]*?)\}/) || [])[1] || '';
  check('wide gear tables stay bounded and use fixed column layout during resize',
    gearScrollRule.includes('max-width: 100%')
      && gearScrollRule.includes('min-width: 0')
      && gearScrollRule.includes('overflow-x: auto')
      && armouryTableRule.includes('table-layout: fixed'));

  return { name: 'CSS quality and theme cascade', failures, total };
};
