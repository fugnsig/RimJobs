const fs = require('fs');
const path = require('path');

module.exports = function run() {
  let total = 0, failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const appHtml = fs.readFileSync(path.join(root, 'files', 'rimjobs.html'), 'utf8');
  const logoHtml = fs.readFileSync(path.join(root, 'files', 'collapsed-logo.html'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'files', 'styles.css'), 'utf8');

  check('collapsed surface loads a dedicated lightweight window',
    main.includes("collapsedLogoWin.loadFile(path.join(__dirname, 'files', 'collapsed-logo.html'))"));
  check('main window stays alive and is hidden during logo mode',
    main.includes('win.hide();') && main.includes("logoModeState = 'logo'"));
  check('logo window is frameless and absent from the taskbar',
    /function createCollapsedLogoWindow[\s\S]*frame: false[\s\S]*skipTaskbar: true/.test(main));
  check('logo window remains genuinely transparent in every graphics mode',
    /function createCollapsedLogoWindow[\s\S]*transparent: true[\s\S]*backgroundColor: '#00000000'/.test(main));
  check('logo mode is a guarded transition state machine',
    ['full', 'collapsing', 'logo', 'restoring'].every(state => main.includes("'" + state + "'")));
  check('collapsed document has exactly one visible body element',
    /<body>\s*<img id="collapsedLogo"[^>]*>\s*<script>/.test(logoHtml));
  check('collapsed document contains no status or notification interface',
    !/(class|id)="[^"]*(badge|notification|status|tooltip|menu)[^"]*"/i.test(logoHtml));
  check('click restores and drag does not restore',
    logoHtml.includes('if (!wasDragging) window.overlay.restoreFromLogo()')
      && logoHtml.includes('window.overlay.logoDragMove'));
  check('drag release snaps and persists monitor-relative placement',
    main.includes('COLLAPSED_LOGO_SNAP') && main.includes('xRatio') && main.includes('yRatio'));
  check('tray, hotkey and second launch restore logo mode',
    (main.match(/logoModeState === 'logo'/g) || []).length >= 3);
  check('collapse and restore use renderer animation handoff',
    appHtml.includes('logoCollapseReady') && appHtml.includes('onLogoRestoreMain')
      && styles.includes('@keyframes rimjobsCollapseIntoLogo'));
  check('client logo collapses the window without creating the old toast',
    /class="logo-img-wrap"[^>]*window\.overlay\.minimize\(\)/.test(appHtml)
      && !appHtml.includes("App.toast('Tongue-in-cheek colony management.')"));
  check('collapse origin is always the client logo',
    appHtml.includes('var centreX = rect.left + rect.width / 2;')
      && main.includes("win.webContents.send('logo-collapse-request');"));
  check('floating hover mirrors the client logo without rescaling the raster',
    logoHtml.includes('transform: translate3d(0, -2px, 0)')
      && logoHtml.includes('radial-gradient(circle')
      && !logoHtml.includes('filter:')
      && !logoHtml.includes('scale(1.035)'));
  check('transitions use compositor-only motion and event-aligned handoffs',
    styles.includes('scale3d(0.035, 0.035, 1)')
      && !styles.includes('will-change: transform, opacity, filter')
      && appHtml.includes("body.addEventListener('animationend', finish)"));
  check('reduced motion uses a short fade',
    logoHtml.includes('prefers-reduced-motion: reduce')
      && styles.includes('prefers-reduced-motion: reduce'));
  check('preload exposes only explicit logo IPC operations',
    preload.includes('restoreFromLogo') && preload.includes('logoDragStart')
      && preload.includes('onCollapsedLogoHide'));
  check('throw motion is refresh-paced and bounded to the release display',
    main.includes('display.displayFrequency')
      && main.includes('advanceMotion(expectedMotion, elapsedSeconds, expectedMotion.perimeter)'));
  check('pressing a moving logo catches it before the next drag',
    /window-logo-drag-start[\s\S]*stopCollapsedLogoMotion\(false\)/.test(main));
  check('renderer receives rolling motion through isolated IPC',
    preload.includes('onCollapsedLogoMotion')
      && logoHtml.includes("motion.phase === 'moving'"));
  check('renderer spin is paced by requestAnimationFrame',
    logoHtml.includes('requestAnimationFrame(renderRollFrame)')
      && main.includes('now - next.lastVisualSyncAt >= 200'));
  check('motion supports each reported display refresh rate without a 240 Hz cap',
    main.includes('1000 / refreshRate') && !main.includes('Math.min(240'));
  check('right click anchor is persistent and visually subtle',
    preload.includes('toggleLogoAnchor')
      && main.includes('anchored: collapsedLogoAnchored')
      && logoHtml.includes('body.logo-anchored::after'));

  return { name: 'floating logo window lifecycle', total, failures };
};
