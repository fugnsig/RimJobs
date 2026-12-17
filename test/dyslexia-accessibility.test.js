/**
 * Dyslexia-friendly typography: bundled and licensed font faces, persisted
 * app-wide toggle, DOM coverage, and matching canvas and SVG labels.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };

  const root = path.join(__dirname, '..');
  const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
  const css = read('files/styles.css');
  const app = read('files/app.js');
  const save = read('files/app-save.js');
  const render = read('files/app-render.js');
  const tabs = read('files/app-tabs.js');
  const relations = read('files/app-relations.js');
  const blueprint = read('files/app-blueprint.js');
  const charts = read('files/charts.js');
  const packageJson = read('package.json');
  const licence = read('files/fonts/OpenDyslexic-OFL-1.1.txt');

  check('setting defaults off', app.includes('dyslexiaFontMode: false'));
  check('loaded value is a strict boolean', save.includes('dyslexiaFontMode = this.state.settings.dyslexiaFontMode === true'));
  check('General reset restores the default font', render.includes('this.state.settings.dyslexiaFontMode = false'));
  check('Settings exposes a labelled toggle', tabs.includes('Dyslexia-friendly font')
    && tabs.includes('App.setDyslexiaFontMode(this.checked)'));
  check('Settings links OpenDyslexic to its official website safely',
    tabs.includes('href="https://opendyslexic.org/"')
      && tabs.includes("window.overlay.openExternal('https://opendyslexic.org/')")
      && tabs.includes('aria-label="Visit the OpenDyslexic website"')
      && tabs.includes('designed by Abbie Gonzalez'));

  const setter = (app.match(/setDyslexiaFontMode\(enabled\) \{([\s\S]*?)\n  \},/) || [])[1] || '';
  check('toggle applies, redraws, persists, and reports the change', setter.includes('this.applyTheme()')
    && setter.includes('this.renderAll()') && setter.includes('this.triggerAutoSave()')
    && setter.includes('Dyslexia-friendly font enabled'));
  check('theme application exposes DOM class and reading-font state',
    app.includes("classList.toggle('dyslexia-font-mode', dyslexiaFontMode)")
      && app.includes("setAttribute('data-reading-font', dyslexiaFontMode ? 'opendyslexic' : 'default')"));

  check('default family token remains Arial', css.includes('--app-font-family: Arial, sans-serif;'));
  check('enabled family token selects bundled OpenDyslexic',
    css.includes("body.dyslexia-font-mode {\n  --app-font-family: 'OpenDyslexic RimJobs', sans-serif;"));
  check('all DOM and generated text is overridden without synthetic faces',
    css.includes('body.dyslexia-font-mode *::before')
      && css.includes('font-family: var(--app-font-family) !important;')
      && css.includes('font-synthesis: none;'));

  const faces = [...css.matchAll(/@font-face\s*\{([\s\S]*?)\}/g)].map(match => match[1]);
  const hasFace = (file, style, weight) => faces.some(face => face.includes(`fonts/${file}`)
    && face.includes(`font-style: ${style};`) && face.includes(`font-weight: ${weight};`));
  check('regular face is mapped explicitly', hasFace('OpenDyslexic-Regular.otf', 'normal', 400));
  check('bold face is mapped explicitly', hasFace('OpenDyslexic-Bold.otf', 'normal', 700));
  check('italic face is mapped explicitly', hasFace('OpenDyslexic-Italic.otf', 'italic', 400));
  check('bold-italic face is mapped explicitly', hasFace('OpenDyslexic-BoldItalic.otf', 'italic', 700));

  const expectedHashes = {
    'OpenDyslexic-Regular.otf': '215f0b29780dbafa8c02f2f22118fb9e2ab6b27b6686e3f13c8754041a035f64',
    'OpenDyslexic-Bold.otf': 'ee7a8b9590a78e183826d16d6a22a50f6253c62e2f7f5e0e01ef44eb0676a9e0',
    'OpenDyslexic-Italic.otf': 'bd5c83e5c2a3e203fe816330572afe4ece576f8e2c20fb6359bd399e6ef37aaf',
    'OpenDyslexic-BoldItalic.otf': 'b71c9e7d71ae9c575a539fd109523c6eb76dcfd1696da7fba262e2216314a8b0',
  };
  check('all supplied font binaries are bundled unchanged', Object.entries(expectedHashes).every(([file, expected]) => {
    const data = fs.readFileSync(path.join(root, 'files', 'fonts', file));
    return crypto.createHash('sha256').update(data).digest('hex') === expected;
  }));
  check('font copyright and complete OFL are bundled', licence.includes('Copyright (c) 2019-07-29, Abbie Gonzalez')
    && licence.includes('Reserved Font Name OpenDyslexic')
    && licence.includes('SIL OPEN FONT LICENSE Version 1.1')
    && licence.includes('PERMISSION & CONDITIONS') && licence.includes('DISCLAIMER'));

  check('canvas helper selects the active family and retains weight and style',
    app.includes('_canvasFont(sizePx, weight = \'normal\', style = \'normal\')')
      && app.includes('? \'"OpenDyslexic RimJobs"\'')
      && app.includes("style === 'normal'") && app.includes("weight === 'normal'"));
  check('relations canvas uses the shared font helper', relations.includes('this._canvasFont(')
    && !/ctx\.font\s*=.*Arial/.test(relations));
  check('blueprint canvas uses the shared font helper', blueprint.includes('this._canvasFont(')
    && !/ctx\.font\s*=.*Arial/.test(blueprint));
  check('SVG chart labels use the active app font', charts.includes('font-family="var(--app-font-family)"'));
  check('manual explains face and theme independence', tabs.includes('regular, bold, italic, and bold-italic text throughout the app')
    && tabs.includes('works independently with every theme and palette combination'));
  check('build packaging includes font directory', packageJson.includes('"files/**/*"'));

  return { name: 'dyslexia-friendly typography', failures, total };
};
