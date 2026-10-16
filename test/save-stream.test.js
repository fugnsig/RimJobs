/**
 * Save streaming: multi-byte UTF-8 survives arbitrary chunk boundaries and the
 * main process never returns a complete save XML string through one IPC result.
 */
const fs = require('fs');
const path = require('path');
const { TextDecoder, TextEncoder } = require('util');
const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let failures = 0, total = 0;
  const fail = message => { failures++; console.log('  FAIL', message); };
  const check = (label, condition) => { total++; if (!condition) fail(`[${label}]`); };
  const eq = (label, got, expected) => check(
    `${label}: got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`,
    got === expected
  );

  const source = '<savegame><name>Grüße 世界</name><value>42</value></savegame>';
  const encoded = new TextEncoder().encode(source);
  const splitPoints = [0, 18, 19, 23, encoded.length];
  let call = 0;
  const window = {
    overlay: {
      async readSaveFileChunk(_filePath, offset) {
        const expectedOffset = splitPoints[call];
        const end = splitPoints[++call];
        if (offset !== expectedOffset) return { error: 'Unexpected offset' };
        const data = encoded.slice(offset, end);
        return { data, bytesRead: data.length, totalBytes: encoded.length };
      },
    },
  };
  const ctx = loadScripts(['app-save.js'], {
    App: {}, window, TextDecoder, Uint8Array,
    document: { getElementById: () => null, body: { prepend() {} } },
  });
  const text = await ctx.App._readSaveText({ filePath: 'test.rws', bytes: encoded.length });
  eq('streamed UTF-8 text is reconstructed exactly', text, source);
  eq('reader requests every supplied chunk', call, splitPoints.length - 1);

  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  check('main exposes bounded chunk reader', mainSource.includes("ipcMain.handle('read-save-file-chunk'"));
  check('open-save-file returns a stream descriptor', mainSource.includes("appendCrashReport('save.file-stream-ready'"));
  check('old full XML return is absent', !mainSource.includes('return { xml, filePath, wealth: extractColonyWealth(xml) }'));

  const rendererSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-save.js'), 'utf8');
  check('existing imported colony favours replacement', rendererSource.includes("'Replace Imported Save'"));
  check('replacement remains an explicit replace-mode action', rendererSource.includes("confirmSaveImport('replace')"));

  return { name: 'save file streaming and re-import', failures, total };
};
