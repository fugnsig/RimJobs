const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

let window;

function finish(error) {
  if (error) {
    console.error('FAIL electron widget assignment pills smoke:', error.stack || error);
    process.exitCode = 1;
  } else {
    console.log('PASS electron widget assignment pills smoke');
  }
  if (window && !window.isDestroyed()) window.destroy();
  app.quit();
}

ipcMain.handle('get-app-version', () => 'test');
ipcMain.handle('get-graphics-status', () => ({ softwareRendering: false, opacitySupported: true }));
ipcMain.handle('record-crash-probe', () => true);
ipcMain.handle('save-app-state', () => ({ ok: true }));
ipcMain.on('load-app-state-sync', event => { event.returnValue = null; });
ipcMain.on('clipboard-read-sync', event => { event.returnValue = ''; });
ipcMain.on('apply-startup-mode', () => {});
ipcMain.on('renderer-ready', () => {});
ipcMain.on('window-set-sizes', () => {});
ipcMain.on('set-native-theme', () => {});

app.whenReady().then(async () => {
  window = new BrowserWindow({
    width: 420,
    height: 600,
    show: false,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  await window.loadFile(path.join(__dirname, '..', 'files', 'rimjobs.html'));
  await window.webContents.executeJavaScript('App.state.settings.showWindowResizeDimensions = true');
  window.webContents.send('window-resize-dimensions', { width: 731, height: 509, phase: 'resizing' });
  await new Promise(resolve => setTimeout(resolve, 40));
  const resizeTag = await window.webContents.executeJavaScript(`(() => {
    const tag = document.getElementById('windowResizeDimensions');
    return tag ? { text: tag.textContent, visible: tag.classList.contains('visible') } : null;
  })()`);
  if (!resizeTag || resizeTag.text !== '731 x 509 px' || !resizeTag.visible) {
    throw new Error(`window resize dimensions tag did not appear: ${JSON.stringify(resizeTag)}`);
  }
  if (process.env.RIMJOBS_RESIZE_TAG_CAPTURE) {
    window.showInactive();
    await new Promise(resolve => setTimeout(resolve, 80));
    const capture = await window.capturePage();
    if (capture.isEmpty()) throw new Error('resize dimensions tag capture was empty');
    fs.writeFileSync(process.env.RIMJOBS_RESIZE_TAG_CAPTURE, capture.toPNG());
  }
  await new Promise(resolve => setTimeout(resolve, 740));
  const resizeTagHeld = await window.webContents.executeJavaScript(
    "document.getElementById('windowResizeDimensions').classList.contains('visible')"
  );
  if (!resizeTagHeld) throw new Error('window resize dimensions tag faded before resize ended');
  window.webContents.send('window-resize-dimensions', { width: 731, height: 509, phase: 'end' });
  await new Promise(resolve => setTimeout(resolve, 740));
  const resizeTagHidden = await window.webContents.executeJavaScript(
    "!document.getElementById('windowResizeDimensions').classList.contains('visible')"
  );
  if (!resizeTagHidden) throw new Error('window resize dimensions tag did not fade away');
  const layout = await window.webContents.executeJavaScript(`(() => {
    const bar = document.createElement('div');
    bar.id = 'widgetPillSmokeFixture';
    bar.className = 'summary-bar';
    bar.style.cssText = 'position:fixed;left:12px;top:12px;width:396px;z-index:9999';
    bar.innerHTML = [
      '<div class="sum-pill">3 colonists</div>',
      '<div class="sum-pill ok">Firefight <b>3</b></div>',
      '<div class="sum-pill warn">Patient <b>1</b></div>',
      '<div class="sum-pill ok">Doctor <b>2</b></div>',
      '<div class="sum-pill" style="cursor:pointer; border-style:dashed">Long conflict explanation remains readable</div>'
    ].join('');
    document.body.appendChild(bar);
    const pills = [...bar.children];
    const count = pills[1].querySelector('b').getBoundingClientRect();
    const assignment = pills[1].getBoundingClientRect();
    const toolbarControls = [
      'manualPrioBtn', 'priorityRangePill', 'colonyFocusPill', 'jobColumnsBtn',
      'autoAssignBtn', 'priorityLockBtn', 'optimizerToggle'
    ].map(id => document.getElementById(id).getBoundingClientRect());
    const toolbar = document.getElementById('filterTabs');
    const toolbarStyle = getComputedStyle(toolbar);
    const toolbarContentWidth = toolbar.clientWidth
      - parseFloat(toolbarStyle.paddingLeft) - parseFloat(toolbarStyle.paddingRight);
    return {
      display: getComputedStyle(bar).display,
      textAlign: getComputedStyle(pills[1]).textAlign,
      justifyContent: getComputedStyle(pills[1]).justifyContent,
      borderRadius: getComputedStyle(pills[1]).borderRadius,
      regularWidths: pills.slice(0, 4).map(pill => pill.getBoundingClientRect().width),
      regularHeights: pills.slice(0, 4).map(pill => pill.getBoundingClientRect().height),
      toolbarHeights: toolbarControls.map(rect => rect.height),
      countRightGap: assignment.right - count.right,
      alertWidth: pills[4].getBoundingClientRect().width,
      barWidth: bar.getBoundingClientRect().width
    };
  })()`);
  const widthsEqual = Math.max(...layout.regularWidths) - Math.min(...layout.regularWidths) < 0.5;
  const heightsEqual = Math.max(...layout.regularHeights) - Math.min(...layout.regularHeights) < 0.5;
  const alertSpansRow = Math.abs(layout.alertWidth - layout.barWidth) < 0.5;
  const toolbarAligned = Math.max(...layout.toolbarHeights) - Math.min(...layout.toolbarHeights) < 0.5;
  const neatlyAligned = layout.textAlign === 'left'
    && layout.justifyContent === 'flex-start'
    && layout.borderRadius === '7px'
    && layout.countRightGap >= 7 && layout.countRightGap <= 10;
  if (layout.display !== 'grid' || !widthsEqual || !heightsEqual || !alertSpansRow
      || !neatlyAligned || !toolbarAligned) {
    throw new Error(`unexpected widget pill layout: ${JSON.stringify(layout)}`);
  }
  await window.webContents.executeJavaScript("document.getElementById('widgetPillSmokeFixture').remove()");
  if (process.env.RIMJOBS_WIDGET_CAPTURE) {
    window.showInactive();
    await new Promise(resolve => setTimeout(resolve, 180));
    let capture = await window.capturePage();
    if (capture.isEmpty()) {
      await new Promise(resolve => setTimeout(resolve, 180));
      capture = await window.capturePage();
    }
    if (capture.isEmpty()) throw new Error('widget capture was empty');
    fs.writeFileSync(process.env.RIMJOBS_WIDGET_CAPTURE, capture.toPNG());
  }
  window.setSize(1100, 700);
  await new Promise(resolve => setTimeout(resolve, 180));
  const fullLayout = await window.webContents.executeJavaScript(`(() => {
    const regular = [...document.querySelectorAll('#summaryBar > .sum-pill')]
      .filter(pill => pill.style.borderStyle !== 'dashed');
    const toolbarControls = [
      'manualPrioBtn', 'priorityRangePill', 'colonyFocusPill', 'jobColumnsBtn',
      'autoAssignBtn', 'priorityLockBtn', 'optimizerToggle'
    ].map(id => document.getElementById(id).getBoundingClientRect());
    const toolbar = document.getElementById('filterTabs');
    const toolbarStyle = getComputedStyle(toolbar);
    const toolbarContentWidth = toolbar.clientWidth
      - parseFloat(toolbarStyle.paddingLeft) - parseFloat(toolbarStyle.paddingRight);
    return {
      display: getComputedStyle(document.getElementById('summaryBar')).display,
      widths: regular.map(pill => pill.getBoundingClientRect().width),
      heights: regular.map(pill => pill.getBoundingClientRect().height),
      toolbarHeights: toolbarControls.map(rect => rect.height),
      actionWidths: toolbarControls.slice(4).map(rect => rect.width),
      actionRowWidth: document.querySelector('.priority-toolbar-actions').getBoundingClientRect().width,
      toolbarContentWidth
    };
  })()`);
  const fullWidthsEqual = Math.max(...fullLayout.widths) - Math.min(...fullLayout.widths) < 0.5;
  const fullHeightsEqual = Math.max(...fullLayout.heights) - Math.min(...fullLayout.heights) < 0.5;
  const fullToolbarAligned = Math.max(...fullLayout.toolbarHeights) - Math.min(...fullLayout.toolbarHeights) < 0.5;
  const fullActionWidthsStable = Math.max(...fullLayout.actionWidths)
    - Math.min(...fullLayout.actionWidths) < 0.5;
  const fullActionRowFilled = Math.abs(fullLayout.actionRowWidth - fullLayout.toolbarContentWidth) < 0.5;
  if (fullLayout.display !== 'grid' || !fullWidthsEqual || !fullHeightsEqual
      || !fullToolbarAligned || !fullActionWidthsStable || !fullActionRowFilled) {
    throw new Error(`unexpected full window pill layout: ${JSON.stringify(fullLayout)}`);
  }
  if (process.env.RIMJOBS_FULL_CAPTURE) {
    window.showInactive();
    await new Promise(resolve => setTimeout(resolve, 80));
    const capture = await window.capturePage();
    if (capture.isEmpty()) throw new Error('full window capture was empty');
    fs.writeFileSync(process.env.RIMJOBS_FULL_CAPTURE, capture.toPNG());
  }
  if (process.env.RIMJOBS_LOG_TOOLBAR_WIDTHS === '1') {
    window.webContents.debugger.attach('1.3');
    for (const width of [927, 928, 1000, 1100, 1200, 1243, 1244, 1245, 1250, 1251, 1252, 1253, 1261, 1262]) {
      await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width, height: 850, deviceScaleFactor: 1, mobile: false
      });
      await new Promise(resolve => setTimeout(resolve, 80));
      const metrics = await window.webContents.executeJavaScript(`(() => {
        const ids = ['autoAssignBtn', 'priorityLockBtn', 'optimizerToggle'];
        const buttons = ids.map(id => {
          const rect = document.getElementById(id).getBoundingClientRect();
          return { id, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        });
        const rectOf = selector => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        };
        return { innerWidth, main: rectOf('.main'), toolbar: rectOf('#filterTabs'),
          options: rectOf('.priority-toolbar-options'), actions: rectOf('.priority-toolbar-actions'), buttons };
      })()`);
      console.log('toolbar-width', width, JSON.stringify(metrics));
    }
    window.webContents.debugger.detach();
  }
  if (process.env.RIMJOBS_SWEEP_TOOLBAR === '1') {
    window.webContents.debugger.attach('1.3');
    let previousButtonWidth = null;
    for (let width = 927; width <= 1261; width++) {
      await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width, height: 850, deviceScaleFactor: 1, mobile: false
      });
      const metrics = await window.webContents.executeJavaScript(`(() => {
        const toolbar = document.getElementById('filterTabs');
        const style = getComputedStyle(toolbar);
        const contentWidth = toolbar.clientWidth
          - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const actionWidth = document.querySelector('.priority-toolbar-actions').getBoundingClientRect().width;
        const buttons = ['autoAssignBtn', 'priorityLockBtn', 'optimizerToggle']
          .map(id => document.getElementById(id).getBoundingClientRect());
        return { contentWidth, actionWidth,
          buttonWidths: buttons.map(rect => rect.width), buttonHeights: buttons.map(rect => rect.height) };
      })()`);
      const equal = Math.max(...metrics.buttonWidths) - Math.min(...metrics.buttonWidths) < 0.5;
      const filled = Math.abs(metrics.contentWidth - metrics.actionWidth) < 0.5;
      const correctHeight = metrics.buttonHeights.every(height => Math.abs(height - 34) < 0.5);
      const currentButtonWidth = metrics.buttonWidths[0];
      const fluid = previousButtonWidth == null || Math.abs(currentButtonWidth - previousButtonWidth) < 1;
      if (!equal || !filled || !correctHeight || !fluid) {
        throw new Error(`toolbar is not fluid at ${width}px: ${JSON.stringify(metrics)}`);
      }
      previousButtonWidth = currentButtonWidth;
    }
    window.webContents.debugger.detach();
    console.log('PASS priority toolbar fluid sweep 927-1261');
  }
  finish();
}).catch(finish);
