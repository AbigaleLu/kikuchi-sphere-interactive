// Keep product copy, guidance and attribution identical across both viewers.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index-drawings.html'), 'utf8');
function replace(from, to) {
  if (!html.includes(from)) throw new Error('Missing shared page anchor: ' + from);
  html = html.replace(from, to);
}
replace('<title>菊池球 · FCC / BCC / HCP 交互模型</title>', '<title>菊池球 · FCC / BCC / HCP 轻量交互模型</title>');
const style = html.match(/<link rel="stylesheet" href="style\.css\?[^"]+">/)[0];
replace(style, style + '\n  ' + style.replace('style.css?', 'style-lite.css?'));
replace('src="viewer-drawings.js?', 'src="viewer-lite.js?');
replace('data-goatcounter-settings=\'{"path":"/kikuchi/full"}\'', 'data-goatcounter-settings=\'{"path":"/kikuchi/lite"}\'');
replace('<body class="teaching-app">', '<body class="teaching-app lite-app">');
replace('</span><button id="retry"', '</span><progress id="loading-progress" aria-label="图纸加载进度"></progress><button id="retry"');
replace('id="retry"', 'id="retry-model"');
replace('<p class="detail" id="face-description">点选模型表面，查看对应的局部图案。</p>', '<p class="detail" id="face-description">点选模型表面，查看对应的局部图案。</p>\n        <p class="detail" id="detail-status" role="status"></p><progress id="detail-progress" aria-label="图纸加载进度" hidden></progress><button id="retry-detail" class="text-button" type="button" hidden>重试高清图</button>');
replace('当前为全清晰视图，所有面保留原分辨率。<a href="index-lite.html" id="render-mode-link">切换轻量视图 ↗</a>', '停下或点选后自动看高清。<a href="index-drawings.html" id="render-mode-link">切换全清晰视图 ↗</a>');

fs.writeFileSync(path.join(root, 'index-lite.html'), html);
// Root and explicit legacy URL share the same bytes. Preserve query and hash
// without paying an extra navigation before the browser can discover scripts.
fs.writeFileSync(path.join(root, 'index.html'), html);

// The guide has a private instance of exactly the same viewer and controls.
// No outgoing analytics, tracking elements or page-level dialogs in the frame.
const lesson = fs.readFileSync(path.join(root, 'scripts/guide-stage.html'), 'utf8');
const guidePage = html
  .replace(/  <script id="early-day-scan">[\s\S]*?<\/script>\n/, '')
  .replace('<script src="guide.js?', '<link rel="stylesheet" href="guide.css?v=20270101-r1">\n  <script src="guide-player.js?')
  .replace('<title>菊池球 · FCC / BCC / HCP 轻量交互模型</title>',
    '<title>菊池球 · 操作指南</title>\n  <meta name="robots" content="noindex">')
  .replace(/  <script src="usage-stats[^>]+><\/script>\n/, '')
  .replace('class="teaching-app lite-app"', 'class="teaching-app lite-app lesson"')
  .replace(/  <a class="skip-link"[\s\S]*?  <main>/, '  <main inert>')
  .replace(/  <dialog id="crystal-dialog"[\s\S]*?<\/body>/, lesson + '</body>')
  .replace(/ data-goatcounter-[\w-]+="[^"]*"/g, '');
fs.writeFileSync(path.join(root, 'index-guide.html'), guidePage);
console.log('Synced the root, lite viewer and isolated guide.');
