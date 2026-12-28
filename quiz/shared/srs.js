// 間隔複習（SM-2 簡化版）+ 進度儀表板（2026-12-28）
// 機制參考熱門開源題庫的錯題本/間隔複習/進度圖概念，原創實作未抄碼。
// 資料存本機 localStorage：srs-<product> {題目hash:{due,iv,ef,seen,ok}}
(function () {
  var product = (location.pathname.replace(/\/$/, "").split("/").pop()) || "quiz";
  var KEY = "srs-" + product, DAY = 864e5;
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } }
  function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return "q" + (h >>> 0); }
  function record(qtext, ok) {
    var d = load(), k = hash(qtext), r = d[k] || { iv: 0, ef: 2.5, seen: 0, ok: 0, q: qtext };
    r.seen++; if (ok) r.ok++;
    if (!ok) { r.iv = 0; r.ef = Math.max(1.3, r.ef - 0.2); r.due = Date.now() + 10 * 6e4; }
    else { r.iv = r.iv === 0 ? 1 : r.iv === 1 ? 3 : Math.round(r.iv * r.ef); r.due = Date.now() + r.iv * DAY; }
    d[k] = r; save(d); renderDash();
  }
  // 攔截答題：點選項後看是否被標 right
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".opt");
    if (!b || b.disabled) return;
    var card = b.closest(".card"); if (!card) return;
    var qb = card.querySelector("b"); if (!qb) return;
    var qtext = qb.textContent;
    setTimeout(function () { record(qtext, b.classList.contains("right")); }, 30);
  }, true);
  function stats() {
    var d = load(), now = Date.now(), seen = 0, ok = 0, due = 0, learned = 0;
    Object.values(d).forEach(function (r) { seen += r.seen; ok += r.ok; if (r.due <= now) due++; if (r.iv >= 3) learned++; });
    return { seen: seen, ok: ok, due: due, learned: learned, total: Object.keys(d).length };
  }
  var dash = null;
  function renderDash() {
    var root = document.getElementById("quizRoot");
    if (!root || root.hidden) return;
    if (!dash) {
      dash = document.createElement("div");
      dash.className = "card"; dash.id = "srsDash";
      var inner = root.querySelector("div") || root;
      inner.insertBefore(dash, inner.children[2] || null);
    }
    var s = stats(), rate = s.seen ? Math.round(s.ok / s.seen * 100) : 0;
    dash.innerHTML = "<b>📈 學習進度</b>" +
      "<p class='sub'>已答 " + s.seen + " 題・答對率 " + rate + "%・已掌握 " + s.learned + " 題・今日到期複習 " + s.due + " 題</p>" +
      "<div style='background:#f0e2d0;border-radius:999px;height:12px;overflow:hidden'><div style='height:100%;width:" + rate + "%;background:#FF7453'></div></div>" +
      "<button id='srsBtn' style='margin-top:10px'>🔁 間隔複習（到期 " + s.due + " 題）</button>";
    document.getElementById("srsBtn").onclick = startReview;
  }
  function startReview() {
    var d = load(), now = Date.now();
    var dueQ = Object.values(d).filter(function (r) { return r.due <= now; }).map(function (r) { return r.q; });
    var box = document.getElementById("box");
    if (!dueQ.length) { box.innerHTML = "<div class='card'>🎉 目前沒有到期複習題，先做章節練習或模擬考累積吧</div>"; return; }
    try {
      // 內層題庫全域：Q / list / i / score / answered / render
      list = Q.filter(function (q) { return dueQ.indexOf(q.q) >= 0; });
      i = 0; score = 0; answered = 0; render();
    } catch (e) {
      box.innerHTML = "<div class='card'>到期複習 " + dueQ.length + " 題，請用錯題本複習</div>";
    }
  }
  // 解鎖後 quizRoot 顯示時掛儀表板
  var root = document.getElementById("quizRoot");
  if (root) new MutationObserver(renderDash).observe(root, { attributes: true, attributeFilter: ["hidden"] });
  renderDash();
})();
