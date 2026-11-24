const vscode = require('vscode');
const crypto = require('crypto');
const { buildGraph, EXT_MAP } = require('./parser');

const IGNORED = ['node_modules','dist','out','build','.git','__pycache__','target','vendor','.gradle','bin','obj','.dart_tool'];
const SOURCES = `**/*.{${Object.keys(EXT_MAP).map(e => e.slice(1)).join(',')}}`;

let panel;
let ids = new Set();
let scanId = 0;

const toId = uri => vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/');
const post = message => panel?.webview.postMessage(message);
const info = text => vscode.window.showInformationMessage(`Dependency Graph: ${text}`);
const fail = text => vscode.window.showErrorMessage(`Dependency Graph: ${text}`);

async function scan() {
const uris = await vscode.workspace.findFiles(SOURCES, `**/{${IGNORED.join(',')}}/**`);
const files = {};
await Promise.all(uris.map(async uri => {
try {
files[toId(uri)] = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
} catch {}
}));
return buildGraph(files);
}

async function refresh() {
if (!panel) return;
const run = ++scanId;
post({ type: 'scanning' });
try {
const graph = await scan();
if (run !== scanId) return;
ids = new Set(graph.nodes.map(n => n.id));
post({ type: 'graph', graph});
} catch (err) {
post({ type: 'graph', graph: { nodes: [], edges: [], cycles: [] } });
fail(`scan failed: ${err.message}`);
}
}

function openFile(id) {
if (!ids.has(id)) return;
const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, id);
const options = { viewColumn: vscode.ViewColumn.Beside. preserveFocus: true, preview: true };
vscode.window.showTextDocument(uri, options).then(undefined, err => fail(err.message));
}

function html(webview, extensionUri) {
const nonce = crypto.randomBytes(16).toString('hex');
const media = file => webview.asWebviewUrl(vscode.Uri.joinPath(extensionUri, 'media', file));
return `<!DOCTYPEhtml>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${media('graph.css')}">
<title>Dependency Graph</title>
</head>
<body>
<header id="bar">
<label class="search">
<span data-icon="search"></span>
<input id="search" type="text" placeholder="Search files" aria-label="Search files by name" spellcheck="false" autocomplete="off">
<span id="matches" aria-live="polite"></span>
</label>
<select id="folder" aria-label="Filter by folder"></select>
<div id="exts" class="segmented" role="group" aria-label="Filter by file extension"></div>
<span class="grow"></span>
<div class="segmented" role="group" aria-label="Zoom">
<button id="zoomOut" data-icon="minus" aria-label="Zoom out" title="Zoom out"></button>
<button id="zoomLevel" title="Zoom to 100%">100%</button>
<button id="zoomIn" data-icon="plus" aria-label="Zoom in" title="Zoom in"></button>
</div>
 <button id="reset" data-icon="fit" aria-label="Reset view" title="Reset view"></button>
<button id="refresh" data-icon="refresh" aria-label="Refresh graph" title="Rescan the workspace"></button>
</header>
<main>
<section id="stage">
<svg id="svg" role="group" aria-label="Dependency graph">
<defs id="defs"></defs>
<g id="view"><g id="edges"></g><g id="nodes"></g></g>
</svg>
<div id="legend"></div>
<div id="empty"></div>
</section>
<aside id="side" aria-label="File details"></aside>
</main>
<footer>
<span id="status" role="status"></span>
</footer>
<script nonce="${nonce}" src="${media('graph.js')}"></script>
</body>
</html>`;
}

function show(context) {
if (!vscode.workspace.workspaceFolders) {
info('open a folder first.');
return;
}
if (panel) {
panel.reveal();
return;
}
panel = vscode.window.createWebviewPanel('depGraph', 'Dependency Graph', vscode.ViewColumn.One, {
enableScripts: true,
retainContextWhenHidden: true,
localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
});
panel.onDidDispose(() => {
panel = undefined;
ids = new Set();
});
panel.webview.onDidReceiveMessage(message => {
if (message.type === 'ready' || message.type === 'refresh') refresh();
if (message.type === 'open') openFile(message.id);
});
panel.webview.html = html(panel.webview, context.extensionUri);
}
exports.activate = context => {
  context.subscriptions.push(
    vscode.commands.registerCommand('depGraph.show', () => show(context)),
    vscode.commands.registerCommand('depGraph.refresh', refresh),
  );
};