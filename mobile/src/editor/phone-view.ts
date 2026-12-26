/**
 * Set-up the app injects into the editor's page before it loads (WebView injectedJavaScriptBeforeContentLoaded).
 *
 * The editor has a layout of its own for phones (frontend/lib/mobile/phone.css, docs/APP_PLAN.md Step 5), laid out for
 * the phone's own width. The page is kept at that width and not zoomable: zooming the page would move the bottom bar
 * and the sheets off the screen. The canvas has its own zoom (the Canvas % control under it), and the timeline zooms
 * with two fingers.
 *
 * Also here: Android's file picker filters by the page's accept list and does not know ".fla", so Upload custom showed
 * .fla files greyed out. For a file field that takes .fla, the picker shows every file; the editor picks out ZIP/FLA.
 *
 * Exports (docs/APP_PLAN.md Step 6): the editor makes MP4, GIF, JPEG and PNG on the phone itself, as it does in the desktop
 * app ("cb-export" = "here", frontend/lib/export/exportHere.ts); 4K is not offered on a phone. A finished export is a
 * download (a link to the file, frontend/lib/exportFile.ts), which a WebView does not do: the file goes to the app instead,
 * in pieces (src/editor/export-receiver.ts), and the app offers Save to Gallery and Share. While an export runs (its
 * progress bar is on the page) the app keeps the screen on.
 *
 * Open projects: the editor remembers the projects opened in it (the menu beside the project's name,
 * frontend/lib/openProjects.ts) and does not hear of one deleted or renamed on the app's Home. Before the page starts,
 * its list is brought in line with the projects on the phone: once each time the editor is opened, not again when it
 * goes from one project to another (a full page load), so a project made inside the editor meanwhile stays listed.
 */

/** Bytes per piece of an export sent to the app: a multiple of 3, so that the pieces' base64 joins up. */
const EXPORT_PIECE = 3 * 256 * 1024;

const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';

/** projects: every project on the phone; null when they could not be read (the editor's list is then left as it is). */
export function phoneViewScript(projects: { id: string; title: string }[] | null): string {
  const titles = projects && projects.map((project) => [project.id, project.title]);
  return `(function () {
  try {
    var opened = '${Date.now()}';
    var titles = localStorage.getItem('cb-open-projects-checked') === opened ? null : ${JSON.stringify(titles)};
    localStorage.setItem('cb-open-projects-checked', opened);
    var tabs = JSON.parse(localStorage.getItem('cb-open-projects') || '[]');
    if (titles && Array.isArray(tabs)) {
      titles = new Map(titles);
      localStorage.setItem('cb-open-projects', JSON.stringify(tabs
        .filter(function (tab) { return tab && titles.has(tab.id); })
        .map(function (tab) { return { id: tab.id, title: titles.get(tab.id) }; })));
    }
  } catch (e) { /* storage closed */ }

  var wanted = ${JSON.stringify(VIEWPORT)};
  function fit() {
    var head = document.head;
    if (!head) return;
    var metas = head.querySelectorAll('meta[name="viewport"]');
    if (!metas.length) {
      var meta = document.createElement('meta');
      meta.name = 'viewport';
      head.appendChild(meta);
      metas = [meta];
    }
    for (var i = 0; i < metas.length; i++) if (metas[i].getAttribute('content') !== wanted) metas[i].setAttribute('content', wanted);
  }
  // The page's own viewport tag is kept at this value whenever it is added or changed.
  function watch() {
    if (!document.head) { setTimeout(watch, 10); return; }
    fit();
    new MutationObserver(fit).observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
  }
  watch();

  document.addEventListener('click', function (event) {
    var field = event.target;
    if (field && field.tagName === 'INPUT' && field.type === 'file' && /\\.fla\\b/i.test(field.accept || '')) field.accept = '*/*';
  }, true);

  // ---- Exports
  // Android's WebView has the desktop's Save window (showSaveFilePicker) but cannot show it: it answers "cancelled" at once,
  // and the editor took that as the person cancelling, so Export did nothing. Without it the editor hands the finished file
  // over as a download, which comes to the app (below).
  try { Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true, writable: true }); } catch (e) { /* kept */ }
  try {
    localStorage.setItem('cb-export', 'here');
    if (localStorage.getItem('cb-export-resolution') === '4k') localStorage.setItem('cb-export-resolution', 'fullhd');
  } catch (e) { /* storage closed */ }
  function post(message) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  var PIECE = ${EXPORT_PIECE};
  var nextExport = 1;
  function sendFile(name, blob) {
    var id = nextExport++;
    var offset = 0;
    post({ type: 'export', step: 'start', id: id, name: name, mime: blob.type, size: blob.size });
    function next() {
      if (offset >= blob.size) { post({ type: 'export', step: 'end', id: id }); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var url = String(reader.result);
        post({ type: 'export', step: 'piece', id: id, data: url.slice(url.indexOf(',') + 1) });
        offset += PIECE;
        setTimeout(next, 0);
      };
      reader.onerror = function () { post({ type: 'export', step: 'fail', id: id, reason: String(reader.error) }); };
      reader.readAsDataURL(blob.slice(offset, offset + PIECE));
    }
    next();
  }
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var link = this;
    if (link.download && /^(blob|data):/.test(link.href)) {
      var name = link.download;
      fetch(link.href).then(function (response) { return response.blob(); }).then(
        function (blob) { sendFile(name, blob); },
        function (error) { post({ type: 'export', step: 'fail', id: 0, reason: String(error) }); });
      return;
    }
    return click.call(this);
  };
  var busy = false, looking = 0;
  function look() {
    looking = 0;
    var now = !!document.querySelector('.cb-export-progress');
    if (now !== busy) { busy = now; post({ type: 'export', step: 'busy', on: now }); }
  }
  function watchExports() {
    if (!document.body) { setTimeout(watchExports, 50); return; }
    new MutationObserver(function () { if (!looking) looking = requestAnimationFrame(look); })
      .observe(document.body, { childList: true, subtree: true });
  }
  watchExports();
})();
true;`;
}
