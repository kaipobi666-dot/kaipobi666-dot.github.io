// 一人一碼「輸入碼即開」前端（2026-12-28 改版，拿掉信箱登入連結）
// Firebase 匿名登入（背景自動，使用者無感）+ Firestore 規則強制一人一碼：
// 輸入解鎖碼即綁本裝置（上限 1 台），本裝置記住解鎖、下次自動開。
// 碼本身即憑證（文件 ID = sha256(碼)，不知道碼猜不到文件）。
// 誠實限制：規則版擋一般轉傳（裝置超限被拒）；拿到碼的人只能在 1 台使用、
// 可移除舊裝置；高手可繞（裝置 ID 前端產生、金鑰被有權益者讀出外流）。

// 同源 auth（2027-01-02）：authDomain 用目前網站網域，登入回呼走同源
// /__/auth/handler（Cloudflare Pages Function 代理到 Firebase），避免
// iOS Safari 跨站儲存分割擋掉 firebaseapp.com 的登入狀態（Google 登不進去
// 根因之一）。只對已部署代理的 pages.dev 網域啟用；其他網域（github.io
// 舊站/本機）維持 firebaseapp.com，不影響舊使用者。
// ⚠️ 啟用前置（未完成前不可加網域，否則 Google 會 redirect_uri_mismatch）：
// 1) Google Cloud Console OAuth client 授權重新導向 URI 加
//    https://kaibo-quiz.pages.dev/__/auth/handler（iiiai 同理）
// 2) Apple Services ID Return URL 加同一條
// 代理 Function 已部署（/__/auth/handler 實查已非 SPA fallback），
// 上面兩步完成後把網域加回陣列即啟用同源 auth。
const SAME_ORIGIN_AUTH_HOSTS = ["kaibo-quiz.pages.dev","iiiai-quiz.pages.dev"];
const _authDomain = (typeof location !== "undefined"
  && SAME_ORIGIN_AUTH_HOSTS.includes(location.hostname))
  ? location.hostname : "kaibo-license.firebaseapp.com";
export const FIREBASE_CONFIG = {"apiKey":"AIzaSyCYxmOS4zaGVy8uBFR8JvQZR--twzbXzUw","authDomain":_authDomain,"projectId":"kaibo-license","storageBucket":"kaibo-license.firebasestorage.app","messagingSenderId":"416745967426","appId":"1:416745967426:web:e5b9ba675ffecd57ef42db"};

const DAY = 864e5;
export const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export async function codeHash(code) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normCode(code)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function deviceId() {
  let id = localStorage.getItem("licenseDeviceId");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("licenseDeviceId", id); }
  return id;
}

class FirebaseBackend {
  constructor(product, config) {
    if (!firebase.apps.length) firebase.initializeApp(config);
    this.product = product;
    this.auth = firebase.auth();
    this.db = firebase.firestore();
    this.FV = firebase.firestore.FieldValue;
    this._ready = new Promise((resolve) => {
      const off = this.auth.onAuthStateChanged(() => { off(); resolve(); });
    });
    registerErrLogBackend(this); // 錯誤日誌：雲端補傳/管理員徽章（只註冊一次，見檔尾）
    // 預熱匿名登入（2027-01-02 授權消失事故）：頁面一開就建立/還原匿名
    // 帳號，使用者點 Google/Apple 時 currentUser 已存在，才能 linkWithPopup
    // 保留同一 uid 與既有解鎖；若點擊當下 currentUser 還是 null，只能
    // signInWithPopup 換成全新 uid，匿名時期綁的授權就查不到、看似消失。
    this._ready.then(() => this.ensureAuth()).catch(() => {});
  }
  currentUser() {
    const u = this.auth.currentUser;
    return u ? { email: u.email, uid: u.uid } : null;
  }
  // 背景匿名登入：不用信箱、不用密碼，使用者只輸入解鎖碼
  async ensureAuth() {
    await this._ready;
    if (this.auth.currentUser) return this.auth.currentUser;
    // Google/Apple popup 進行中不可同時匿名登入，兩邊搶 auth 狀態會
    // 互相取消（cancelled-popup-request）或登入後又被匿名帳號蓋掉。
    // （已登入時上面已 return，不會等到自己造成死結。）
    if (this._signInPromise && !this._signInVerifying) {
      try { await this._signInPromise; } catch {}
    }
    if (!this.auth.currentUser) {
      if (!this._anonPromise) {
        this._anonPromise = this.auth.signInAnonymously()
          .catch((e) => { throw friendlyError(e); })
          .finally(() => { this._anonPromise = null; });
      }
      await this._anonPromise;
    }
    return this.auth.currentUser;
  }
  // 舊版相容（頁面已不使用信箱登入）
  async sendLoginLink(email) {
    await this.auth.sendSignInLinkToEmail(email,
      { url: location.origin + location.pathname, handleCodeInApp: true });
    localStorage.setItem("emailForSignIn", email);
    return {};
  }
  async completeLogin() {
    await this._ready;
    if (!this.auth.isSignInWithEmailLink(location.href)) return this.currentUser();
    const email = localStorage.getItem("emailForSignIn")
      || prompt("請輸入你的信箱確認登入");
    const cred = await this.auth.signInWithEmailLink(email, location.href);
    localStorage.removeItem("emailForSignIn");
    history.replaceState(null, "", location.pathname);
    return { email: cred.user.email, uid: cred.user.uid };
  }
  // Google 一鍵登入（主）/ Apple 登入（輔）：匿名帳號先 link 保留既有解鎖，
  // 已有帳號則直接登入；登入後 verify() 以 uid 查授權自動開。
  // 同一時間只開一個 popup：連點、或 Google 未關就點 Apple，Firebase 會
  // 取消前一個並丟 auth/cancelled-popup-request。進行中重複呼叫直接共用
  // 同一個 promise，不再開第二個視窗互相衝突。
  _signInProvider(provider) {
    if (this._signInPromise) return this._signInPromise;
    // popup 取消殘留修復（2027-01-02）：iOS Safari 關閉 Google/Apple
    // 登入分頁後，Firebase popup promise 可能永不回來，畫面卡「登入中…」，
    // 之後點另一種登入共用同一卡住 promise 無跳轉，刷新才消失。
    // 使用者回到本頁（focus/visibility）且 popup 尚未完成，等 2.5 秒讓
    // Firebase 自己回報成功/關閉；仍無結果就視為取消，清除狀態恢復按鈕。
    this._popupSettled = false;
    const inner = this._doSignInProvider(provider);
    let timer = null, onReturn = null, onVis = null;
    const cancelled = new Promise((_, reject) => {
      onReturn = () => {
        if (this._popupSettled) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!this._popupSettled)
            reject(new Error("登入視窗已關閉，沒有登入成功。要綁定帳號請再點一次登入，或直接輸入解鎖碼"));
        }, 2500);
      };
      onVis = () => { if (!document.hidden) onReturn(); };
      window.addEventListener("focus", onReturn);
      document.addEventListener("visibilitychange", onVis);
    });
    this._signInPromise = Promise.race([inner, cancelled]).finally(() => {
      clearTimeout(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onVis);
      this._signInPromise = null;
    });
    return this._signInPromise;
  }
  async _doSignInProvider(provider) {
    // popup 必須在點擊當下同步開啟（2027-01-02）：先 await 任何東西
    // （_ready/匿名登入）會失去使用者手勢，iOS Safari 直接擋 popup，
    // Google/Apple 都登不進去。currentUser 是同步可讀的，直接決定
    // link 或 signIn，popup 開了之後才 await 結果。
    const cur = this.auth.currentUser;
    let popupPromise;
    try {
      popupPromise = (cur && cur.isAnonymous && !this._forceSignInNext)
        ? cur.linkWithPopup(provider)
        : this.auth.signInWithPopup(provider);
    } catch (e) { throw friendlyError(e); }
    this._forceSignInNext = false;
    try {
      await popupPromise;
      this._popupSettled = true;
    } catch (e) {
      this._popupSettled = true;
      const code = e && e.code;
      if (code === "auth/credential-already-in-use"
          || code === "auth/account-exists-with-different-credential") {
        // 此帳號已存在（例如先用 Google 綁過、這次點 Apple，或反之）：
        // 改登入既有帳號。先試 e.credential（不用開視窗）；Apple 授權碼
        // 重用常被拒 invalid-credential，此時不能在 await 後再開 popup
        // （手勢已失效、會被擋），改設旗標請使用者再點一次，下一次點擊
        // 同步開 popup 直接登入既有帳號。
        let recovered = false;
        if (e.credential) {
          try { await this.auth.signInWithCredential(e.credential); recovered = true; }
          catch (e2) {
            if (!/invalid-credential|invalid-verification|credential-already-in-use/.test(e2.code || ""))
              throw friendlyError(e2);
          }
        }
        if (!recovered) {
          this._forceSignInNext = true;
          throw new Error("這個帳號之前已綁定過，請再點一次登入，就會登入原帳號自動開通");
        }
      } else if (code === "auth/provider-already-linked") {
        // 已綁定此登入方式，視為已登入，直接查授權。
      } else if (code === "auth/operation-not-allowed") {
        throw new Error("此登入方式尚未開通，請先用解鎖碼");
      } else {
        throw friendlyError(e);
      }
    }
    this._signInVerifying = true;
    try { return await this.verify(); }
    finally { this._signInVerifying = false; }
  }
  signInGoogle() {
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: "select_account" });
    return this._signInProvider(p);
  }
  signInApple() {
    const p = new firebase.auth.OAuthProvider("apple.com");
    p.addScope("email"); p.addScope("name");
    p.setCustomParameters({ locale: "zh_TW" });
    return this._signInProvider(p);
  }
  async signOut() {
    // 不清本機解鎖記憶（2027-01-02）：授權綁裝置/帳號，登出後匿名
    // verify 仍應還原已購科目；清掉 hash 會讓授權看似消失。
    await this.auth.signOut();
  }
  _hashKey() { return `licenseHash_${this.product}`; }
  _storedHash() { return localStorage.getItem(this._hashKey()); }
  _deviceEntry() {
    return { firstSeen: firebase.firestore.Timestamp.now(),
             label: navigator.userAgent.slice(0, 60) };
  }
  async _ensureEntitlement(hash) {
    const user = this.auth.currentUser;
    await this.db.collection("entitlements").doc(`${user.uid}_${this.product}`).set({
      uid: user.uid, email: user.email || null, product: this.product,
      licenseHash: hash, createdAt: this.FV.serverTimestamp(),
    });
  }
  // 共用檢查：授權文件 -> 裝置綁定 -> 權益索引
  async _activate(hash) {
    const user = this.auth.currentUser;
    const licRef = this.db.collection("licenses").doc(hash);
    const dev = deviceId();
    let result = null;
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(licRef);
      if (!snap.exists) throw new Error("解鎖碼不正確，請確認後再輸入一次");
      const lic = snap.data();
      if (lic.product !== this.product)
        throw new Error("這組解鎖碼不是這個產品的，請確認購買的商品");
      if (lic.status === "revoked") throw new Error("此解鎖碼已停用，請聯絡賣家");
      const expiresAt = lic.expiresAt ? lic.expiresAt.toMillis() : null;
      if (lic.status === "active" && expiresAt && expiresAt <= Date.now()) {
        result = { ok: false, reason: "expired", expiresAt }; return;
      }
      const devices = lic.devices || {};
      // 帳號綁定（2027-01-01）：lic.email 非空 = 已綁 Google/Apple 帳號。
      // 已綁他人帳號 -> 第二帳號不能搶綁；本人換裝置 -> 自動換綁本裝置；
      // 舊匿名綁定（email 空）登入帳號後輸入碼 -> 升級綁帳號。
      if (lic.status === "active" && user.email
          && ((lic.email && lic.email.toLowerCase() === user.email.toLowerCase())
              || (Array.isArray(lic.emails)
                  && lic.emails.some((e) => String(e).toLowerCase() === user.email.toLowerCase())))
          && lic.uid !== user.uid) {
        // 同信箱換 uid（Google↔Apple 同信箱、登入設定切換、帳號重建）：
        // 是同一個人，改綁目前 uid 並換成本裝置，不可判 bound-other 讓
        // 授權消失（2027-01-02 事故根因之一）。
        tx.update(licRef, { uid: user.uid, email: user.email,
                            devices: { [dev]: this._deviceEntry() } });
        result = { ok: true, accountBound: true, devices: [dev],
                   maxDevices: lic.maxDevices, expiresAt };
      } else if (lic.status === "active" && lic.email && lic.uid !== user.uid) {
        result = { ok: false, reason: "bound-other-account",
                   devices: Object.keys(devices), maxDevices: lic.maxDevices, expiresAt };
      } else if (lic.status === "active" && user.email && lic.uid === user.uid
                 && (!devices[dev] || !lic.email)) {
        tx.update(licRef, { email: user.email, devices: { [dev]: this._deviceEntry() } });
        result = { ok: true, accountBound: true, devices: [dev],
                   maxDevices: lic.maxDevices, expiresAt };
      } else if (lic.status === "active" && user.email && !lic.email) {
        tx.update(licRef, { uid: user.uid, email: user.email,
                            devices: { [dev]: this._deviceEntry() } });
        result = { ok: true, accountBound: true, devices: [dev],
                   maxDevices: lic.maxDevices, expiresAt };
      } else if (lic.status === "unused") {
        tx.update(licRef, {
          status: "active", uid: user.uid, email: user.email || null,
          redeemedAt: this.FV.serverTimestamp(),
          expiresAt: lic.durationDays == null ? null
            : firebase.firestore.Timestamp.fromMillis(Date.now() + lic.durationDays * DAY),
          devices: { [dev]: this._deviceEntry() },
        });
        result = { ok: true, devices: [dev], maxDevices: lic.maxDevices,
                   expiresAt: lic.durationDays == null ? null : Date.now() + lic.durationDays * DAY };
      } else if (devices[dev]) {
        result = { ok: true, devices: Object.keys(devices),
                   maxDevices: lic.maxDevices, expiresAt };
      } else if (lic.status === "active" && !user.email && !lic.email
                 && !(Array.isArray(lic.emails) && lic.emails.length)
                 && !lic.domainMigrated && lic.uid !== user.uid
                 && Object.keys(devices).length >= lic.maxDevices) {
        // 匿名換網域一次性遷移（2027-01-02，rules 情況八）：舊站匿名
        // 兌換（email 空）換新網域時匿名 uid 必變、裝置已滿，知道碼即可
        // 一次性換綁本 uid + 本裝置一台並標 domainMigrated；第二次遷移、
        // 已綁帳號者 rules 都擋。redeem 成功後再下載雲端進度（見 redeem）。
        tx.update(licRef, { uid: user.uid, domainMigrated: true,
                            devices: { [dev]: this._deviceEntry() } });
        result = { ok: true, domainMigrated: true, devices: [dev],
                   maxDevices: lic.maxDevices, expiresAt };
      } else if (Object.keys(devices).length >= lic.maxDevices) {
        result = { ok: false, reason: "device-limit",
                   devices: Object.keys(devices), maxDevices: lic.maxDevices, expiresAt };
      } else {
        tx.update(licRef, { [`devices.${dev}`]: this._deviceEntry() });
        result = { ok: true, devices: [...Object.keys(devices), dev],
                   maxDevices: lic.maxDevices, expiresAt };
      }
    });
    if (result.ok) await this._ensureEntitlement(hash);
    return { ...result, currentDevice: dev };
  }
  // 換網域進度備份（2027-01-02）：舊站轉址前呼叫 uploadProgress()
  // 把本機 srs-<product> 上傳 progress/{hash}_{product}（rules 只允許
  // 授權本人 uid 寫）；新站 redeem 成功後 _downloadProgress() 下載寫回。
  // 合併規則：本機無進度直接寫雲端；兩邊都有則逐題取 seen 較大者
  // （seen 相同取 due 較新者），本機較新的題目不被雲端舊進度覆蓋。
  async uploadProgress() {
    await this.ensureAuth();
    const hash = await this._discoverHash();
    if (!hash) return { ok: false, reason: "no-license" };
    const data = localStorage.getItem(`srs-${this.product}`);
    if (!data) return { ok: false, reason: "no-local-progress" };
    try { JSON.parse(data); } catch { return { ok: false, reason: "bad-local-progress" }; }
    if (data.length > 500000) return { ok: false, reason: "progress-too-large" };
    try {
      await this.db.collection("progress").doc(`${hash}_${this.product}`).set({
        licenseHash: hash, product: this.product, data,
        updatedAt: this.FV.serverTimestamp(),
      });
    } catch (e) { throw friendlyError(e); }
    return { ok: true, bytes: data.length };
  }
  async _downloadProgress(hash) {
    try {
      const snap = await this.db.collection("progress")
        .doc(`${hash}_${this.product}`).get();
      if (!snap.exists) return { restored: false, reason: "no-cloud-progress" };
      const cloud = JSON.parse(snap.data().data || "{}");
      const key = `srs-${this.product}`;
      let local = {};
      try { local = JSON.parse(localStorage.getItem(key) || "{}"); } catch {}
      const merged = { ...cloud };
      for (const [q, entry] of Object.entries(local)) {
        const c = merged[q];
        if (!c || (entry.seen || 0) > (c.seen || 0)
            || ((entry.seen || 0) === (c.seen || 0) && (entry.due || 0) > (c.due || 0)))
          merged[q] = entry;
      }
      localStorage.setItem(key, JSON.stringify(merged));
      return { restored: true, questions: Object.keys(merged).length,
               cloudQuestions: Object.keys(cloud).length,
               localQuestions: Object.keys(local).length };
    } catch (e) {
      // 進度下載失敗不可擋解鎖本身；記日誌供管理員追蹤
      logQuizError("progress-download", e);
      return { restored: false, reason: "download-failed" };
    }
  }
  async redeem(code) {
    if (!normCode(code)) throw new Error("請輸入解鎖碼");
    await this.ensureAuth();
    const hash = await codeHash(code);
    let v;
    try { v = await this._activate(hash); }
    catch (e) { throw friendlyError(e); }
    if (v.ok || v.reason === "device-limit")
      localStorage.setItem(this._hashKey(), hash); // 記住本裝置，下次自動開
    if (v.ok) v.progress = await this._downloadProgress(hash);
    this._bindPrompt(v);
    return v;
  }
  // 本機沒有 hash 時（換網域 localStorage 不跟著搬、清快取、換裝置），
  // 以目前帳號 uid、再以信箱查雲端授權，查到就記回本機。
  // 2027-01-02 事故：舊網域匿名兌換的授權只存在舊 origin 的
  // localStorage hash + 舊匿名 uid，新網域兩者都沒有，設定頁全未解鎖；
  // 授權本身還在 Firestore，必須能靠帳號查回。
  async _discoverHash() {
    const stored = this._storedHash();
    if (stored) return stored;
    const user = this.auth.currentUser;
    if (!user) return null;
    const queries = [
      this.db.collection("licenses")
        .where("uid", "==", user.uid).where("product", "==", this.product),
    ];
    if (user.email) {
      queries.push(this.db.collection("licenses")
        .where("email", "==", user.email).where("product", "==", this.product));
      // 多信箱授權（管理員設定，如老闆 kai/torotyas/Apple 三帳號共用一組）
      queries.push(this.db.collection("licenses")
        .where("emails", "array-contains", user.email).where("product", "==", this.product));
    }
    for (const q of queries) {
      try {
        const snap = await q.get();
        const doc = snap.docs.find((d) => d.data().status === "active");
        if (doc) {
          localStorage.setItem(this._hashKey(), doc.id);
          return doc.id;
        }
      } catch (e) { logQuizError("license-discover", e); }
    }
    return null;
  }
  async verify() {
    await this.ensureAuth();
    const hash = await this._discoverHash();
    if (hash) {
      try { const v = await this._activate(hash); this._bindPrompt(v); return v; }
      catch (e) { logQuizError("license-verify", e); return { ok: false, reason: "no-license" }; }
    }
    return { ok: false, reason: "no-license" };
  }
  // 綁 Google 提示（2027-01-02）：匿名解鎖（授權只綁本手機瀏覽器）時
  // 顯示提示條，點了 Google 登入升級綁帳號（linkWithPopup 保留 uid，
  // verify 時 _activate 把 email 寫入授權）；已綁帳號不顯示；關閉後
  // 7 天內不再提示，不綁照常使用、不擋任何功能。
  _bindPrompt(v) {
    try {
      if (typeof document === "undefined" || !document.body) return;
      const user = this.auth.currentUser;
      const existing = document.getElementById("quizBindGooglePrompt");
      if (!v || !v.ok || (user && user.email)) { if (existing) existing.remove(); return; }
      if (existing) return;
      const dismissed = Number(localStorage.getItem("quizBindPromptDismissedAt") || 0);
      if (Date.now() - dismissed < 7 * DAY) return;
      const bar = document.createElement("div");
      bar.id = "quizBindGooglePrompt";
      bar.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9998;background:#281A14;color:#FFF7EC;border-radius:16px;padding:14px 16px;box-shadow:0 8px 32px rgba(0,0,0,.45);font-size:15px;line-height:1.55;display:flex;gap:10px;align-items:center";
      const text = document.createElement("div");
      text.style.cssText = "flex:1";
      text.textContent = "目前只綁這支手機。綁 Google，換手機登入自動找回解鎖。";
      const btn = document.createElement("button");
      btn.textContent = "綁 Google";
      btn.style.cssText = "border:0;border-radius:12px;padding:12px 16px;background:#FF7453;color:#fff;font-weight:700;font-size:15px;white-space:nowrap";
      const close = document.createElement("button");
      close.textContent = "✕";
      close.setAttribute("aria-label", "關閉提示");
      close.style.cssText = "border:0;background:transparent;color:#FFF7EC;font-size:16px;padding:8px";
      close.onclick = () => {
        localStorage.setItem("quizBindPromptDismissedAt", String(Date.now()));
        bar.remove();
      };
      btn.onclick = async () => {
        btn.disabled = true; btn.textContent = "登入中…";
        try {
          const r = await this.signInGoogle();
          if (r && r.ok && this.auth.currentUser && this.auth.currentUser.email) {
            text.textContent = "✅ 已綁 Google，換手機登入自動找回。";
            btn.remove(); close.remove();
            setTimeout(() => bar.remove(), 3500);
          } else {
            text.textContent = "已登入，但這科授權還沒綁上，請輸入解鎖碼完成綁定。";
            btn.disabled = false; btn.textContent = "綁 Google";
          }
        } catch (e) {
          text.textContent = (e && e.message) || "登入沒有完成，不綁也能照常使用。";
          btn.disabled = false; btn.textContent = "綁 Google";
        }
      };
      bar.append(text, btn, close);
      document.body.appendChild(bar);
    } catch {}
  }
  async removeDevice(oldDeviceId) {
    await this.ensureAuth();
    const hash = this._storedHash();
    if (!hash) throw new Error("請先輸入解鎖碼");
    await this.db.collection("licenses").doc(hash)
      .update({ [`devices.${oldDeviceId}`]: this.FV.delete() });
    return this.verify();
  }

  // 設定頁用：讀本產品授權文件（裝置清單/期限），不觸發綁定
  async licenseInfo() {
    await this.ensureAuth();
    // 設定頁不可只讀本機 hash：換網域/換裝置/登入帳號後要靠帳號查回，
    // 否則已購科目全顯示未解鎖（2027-01-02 事故）。
    const hash = await this._discoverHash();
    if (!hash) return null;
    const snap = await this.db.collection("licenses").doc(hash).get();
    if (!snap.exists) return null;
    const lic = snap.data();
    const devices = {};
    for (const [id, v] of Object.entries(lic.devices || {}))
      devices[id] = { label: (v && v.label) || "",
        firstSeen: v && v.firstSeen && v.firstSeen.toMillis ? v.firstSeen.toMillis() : null };
    return { product: lic.product, status: lic.status, devices,
      maxDevices: lic.maxDevices,
      expiresAt: lic.expiresAt ? lic.expiresAt.toMillis() : null,
      currentDevice: deviceId() };
  }
  // 設定頁用：移除裝置（不自動重綁）；移除本裝置同時清本機解鎖記憶
  async detachDevice(devId) {
    await this.ensureAuth();
    const hash = this._storedHash();
    if (!hash) throw new Error("請先輸入解鎖碼");
    await this.db.collection("licenses").doc(hash)
      .update({ [`devices.${devId}`]: this.FV.delete() });
    if (devId === deviceId()) localStorage.removeItem(this._hashKey());
  }
  async contentKey() {
    await this.ensureAuth();
    const snap = await this.db.collection("contentKeys").doc(this.product).get();
    if (!snap.exists) throw new Error("尚未開通此科目");
    return snap.data().key;
  }
}

// 系統錯誤轉白話中文，不把英文錯誤碼丟給買家
export function friendlyError(e) {
  const s = String((e && (e.code || e.message)) || e || "");
  // 系統/設定錯誤（權限規則、網域未授權、登入方式未開通）先記日誌再轉白話；
  // 用戶錯誤（關視窗、碼打錯、離線）在 logQuizError 內過濾，不記為系統錯誤。
  if (/permission-denied|PERMISSION_DENIED|Permission denied|unauthorized-domain|operation-not-allowed|firestore\/internal|auth\/internal-error|data-loss|unimplemented/i.test(s))
    logQuizError("license", e);
  if (/permission-denied|PERMISSION_DENIED|Permission denied/i.test(s))
    return new Error("系統授權設定異常（不是你的碼有問題），請截圖傳蝦皮聊聊，賣家會立刻處理");
  if (/network|offline|unavailable/i.test(s))
    return new Error("網路不穩，請換網路或稍後再試一次");
  if (/unauthorized-domain/i.test(s))
    return new Error("此網址尚未授權登入，請改用賣家提供的連結，或截圖傳蝦皮聊聊");
  if (/cancelled-popup-request|popup-closed-by-user/i.test(s))
    return new Error("登入視窗已關閉，沒有登入成功。要綁定帳號請再點一次登入，或直接輸入解鎖碼");
  if (/popup-blocked/i.test(s))
    return new Error("瀏覽器擋住了登入視窗，請允許彈出視窗後再點一次，或直接輸入解鎖碼");
  if (/account-exists-with-different-credential|credential-already-in-use/i.test(s))
    return new Error("這個信箱已用另一種方式登入過（Google／Apple 其中一種），請改用原來那種登入，或直接輸入解鎖碼");
  if (/invalid-credential|invalid-verification|invalid-email|user-not-found|wrong-password/i.test(s))
    return new Error("登入授權已失效，請再點一次登入；一直失敗請直接輸入解鎖碼，或截圖傳蝦皮聊聊");
  if (/too-many-requests/i.test(s))
    return new Error("登入嘗試太多次，請稍等幾分鐘再試，或直接輸入解鎖碼");
  if (/operation-not-allowed/i.test(s))
    return new Error("此登入方式尚未開通，請先用解鎖碼");
  return e instanceof Error ? e : new Error(s);
}

export function createLicenseClient(product) {
  return new FirebaseBackend(product, FIREBASE_CONFIG);
}

export const REASON_TEXT = {
  "not-logged-in": "請輸入購買後收到的一人一碼",
  "no-license": "請輸入購買後收到的一人一碼解鎖",
  "expired": "使用期限已到期，續購後輸入新的一人一碼即可繼續",
  "device-limit": "已綁定 1 台裝置（上限）。換手機請先移除舊裝置，這台就能加入；或先 Google 登入綁定帳號，之後換裝置登入自動開",
  "bound-other-account": "這組解鎖碼已綁定其他 Google 帳號，請用購買時綁定的帳號登入；不是你的碼請聊聊客服",
};
export const fmtExpiry = (ts) => ts
  ? `使用期限至 ${new Date(ts).toLocaleDateString("zh-TW")}`
  : "永久使用（無到期日）";


/* ================= 錯誤日誌提醒（2027-01-02） =================
   捕捉 window error / unhandledrejection / 資源載入失敗 + 授權系統錯誤，
   去重計次（同指紋 24 小時合併一筆）、先存本機佇列，登入（含匿名）後補傳
   Firestore errorLogs。訊息一律脫敏：不記 email/密碼/驗證碼/解鎖碼/token/
   身分證/手機/長數字串；不存 uid、裝置 ID、網址參數（page 只存 pathname）。
   用戶錯誤（關登入視窗、碼打錯、裝置超限、離線）不記為系統錯誤。
   管理員（kai Google 登入，或本機設 localStorage quiz-errlog-admin=1）才看得到
   左下角 🐞 未處理數徽章，點開可看清單、全部標記已修（清零）、複製日誌；
   一般買家不顯示。window.__quizErr 提供 list/openCount/markAllFixed/log/flush。

   ⚠️ 雲端補傳需先部署 kaibo-license Firestore rules 新增（目前預設全拒，
   補傳會靜默失敗、佇列保留、6 小時後再試，不影響買家）：
     match /errorLogs/{errorId} {
       function isErrAdmin() { return request.auth != null
         && request.auth.token.email == 'kai.pobi666@gmail.com'
         && request.auth.token.email_verified == true; }
       allow create: if request.auth != null
         && request.resource.data.keys().hasOnly(['app','category','action','code','message','page','ua','count','at','lastAt','fixed'])
         && request.resource.data.app == 'quiz'
         && request.resource.data.fixed == false
         && request.resource.data.message is string
         && request.resource.data.message.size() <= 300
         && request.resource.data.action is string
         && request.resource.data.action.size() <= 120
         && request.resource.data.count is int
         && request.resource.data.count >= 1 && request.resource.data.count <= 1000;
       allow read, update, delete: if isErrAdmin();
     }
   誠實限制：匿名登入也可建立（買家多為匿名），欄位白名單+長度上限擋灌水內容，
   但擋不住大量建文件，之後可加 App Check；同錯計次只更新本機（雲端 update 僅管理員）。 */
const ERRLOG_KEY = "quiz-error-logs-v1";
const ERRLOG_ADMIN_EMAILS = ["kai.pobi666@gmail.com"];
let _errBackend = null;
let _errCloudOpen = null; // 管理員查到的雲端未處理筆數（null=未查/查不到）

export function sanitizeErrText(v) {
  return String(v || "")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/g, "$1?[redacted]")
    .replace(/\b(password|passwd|pwd|token|secret|otp|verification[-_ ]?code|api[-_]?key|authorization)\b\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b[A-Za-z][12]\d{8}\b/g, "[id]")
    .replace(/\b09\d{8}\b/g, "[phone]")
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, "[token]")
    .replace(/\b\d{6,}\b/g, "[num]")
    .slice(0, 300);
}
export function isUserQuizError(code, message, name) {
  if (["auth/popup-closed-by-user","auth/cancelled-popup-request","auth/popup-blocked",
       "auth/invalid-credential","auth/wrong-password","auth/user-not-found","auth/invalid-email",
       "auth/email-already-in-use","auth/weak-password","auth/too-many-requests","auth/user-disabled",
       "auth/requires-recent-login","auth/account-exists-with-different-credential",
       "auth/credential-already-in-use","auth/provider-already-linked",
       "auth/network-request-failed","unavailable","deadline-exceeded"].includes(code)) return true;
  if (name === "AbortError") return true;
  const m = String(message || "");
  if (m === "Script error." || /ResizeObserver loop/.test(m) || /user aborted/i.test(m)) return true;
  // 買家操作/環境錯誤（白話訊息版）：碼打錯、買錯科、離線、關視窗等
  return /解鎖碼不正確|不是這個產品|已停用，請聯絡賣家|請輸入解鎖碼|請先輸入解鎖碼|登入視窗已關閉|擋住了登入視窗|另一種方式登入|登入授權已失效|登入嘗試太多次|網路不穩|裝置上限|已綁定其他/.test(m);
}
export function quizErrFingerprint(category, action, code, message) {
  return [category, action, code,
    sanitizeErrText(message).slice(0, 80).toLowerCase().replace(/\d+/g, "#")].join("|");
}
function _errLoad() {
  try { return JSON.parse(globalThis.localStorage?.getItem(ERRLOG_KEY)) || []; }
  catch { return []; }
}
function _errSave(q) {
  try { globalThis.localStorage?.setItem(ERRLOG_KEY, JSON.stringify(q.slice(0, 100))); } catch {}
}
export function quizErrorLogs() { return _errLoad(); }
export function quizOpenErrorCount() { return _errLoad().filter((r) => !r.fixed).length; }

export function logQuizError(action, err) {
  try {
    if (err && err.__errLogged) return null;
    const code = (err && err.code) || "";
    const rawMsg = String((err && err.message) || err || "");
    if (!rawMsg || isUserQuizError(code, rawMsg, err && err.name)) return null;
    const message = sanitizeErrText(rawMsg);
    const category = action === "window.onerror" || action === "unhandledrejection" || action === "resource load"
      ? "runtime" : "license";
    const fp = quizErrFingerprint(category, action, code, message);
    const now = Date.now();
    const q = _errLoad();
    const dup = q.find((r) => !r.fixed && r.fp === fp && now - (r.lastAt || r.at || 0) < 86400000);
    if (dup) { dup.count = (dup.count || 1) + 1; dup.lastAt = now; _errSave(q); _errBadge(); return dup; }
    const rec = {
      id: "qerr-" + now.toString(36) + Math.random().toString(36).slice(2, 7),
      app: "quiz", category, action: String(action || "").slice(0, 120), code, fp,
      message, count: 1, at: now, lastAt: now, fixed: false, cloudSynced: false, nextTry: 0,
      page: typeof location !== "undefined" ? location.pathname : "",
      ua: typeof navigator !== "undefined" ? (navigator.userAgent || "").slice(0, 120) : "",
    };
    q.unshift(rec);
    _errSave(q.filter((r, i) => i < 100 || !r.fixed).slice(0, 100));
    if (err && typeof err === "object") try { err.__errLogged = true; } catch {}
    _errBadge();
    flushQuizErrorLogs();
    return rec;
  } catch { return null; }
}

export function markQuizErrorsFixed() {
  const q = _errLoad(); const now = Date.now(); let n = 0;
  for (const r of q) if (!r.fixed) { r.fixed = true; r.fixedAt = now; n++; }
  _errSave(q); _errBadge();
  return n;
}

function registerErrLogBackend(backend) {
  if (_errBackend) return; // 設定頁一次建 10 個 client，只註冊第一個
  _errBackend = backend;
  try {
    backend.auth.onAuthStateChanged(() => { _errBadge(); flushQuizErrorLogs(); _errFetchCloudOpen(); });
  } catch {}
}

export async function flushQuizErrorLogs() {
  try {
    const b = _errBackend;
    if (!b || !b.auth.currentUser) return 0;
    const q = _errLoad(); const now = Date.now(); let sent = 0;
    for (const r of q) {
      if (r.cloudSynced || r.fixed || now < (r.nextTry || 0)) continue;
      try {
        await b.db.collection("errorLogs").doc(r.id).set({
          app: "quiz", category: r.category, action: r.action, code: r.code || "",
          message: r.message, page: r.page || "", ua: r.ua || "",
          count: r.count || 1, at: r.at, lastAt: r.lastAt || r.at, fixed: false,
        });
        r.cloudSynced = true; sent++;
      } catch { r.nextTry = now + 6 * 3600000; } // rules 未部署/離線：保留佇列，6 小時後再試，不遞迴記錯
    }
    _errSave(q);
    return sent;
  } catch { return 0; }
}

function _errIsAdmin() {
  try {
    if (globalThis.localStorage?.getItem("quiz-errlog-admin") === "1") return true;
    const u = _errBackend && _errBackend.auth.currentUser;
    return !!(u && u.email && ERRLOG_ADMIN_EMAILS.includes(u.email.toLowerCase()));
  } catch { return false; }
}
async function _errFetchCloudOpen() {
  try {
    if (!_errBackend || !_errIsAdmin()) return;
    const snap = await _errBackend.db.collection("errorLogs")
      .where("fixed", "==", false).limit(50).get();
    _errCloudOpen = snap.size; _errBadge();
  } catch { _errCloudOpen = null; } // rules 未部署時查不到，不吵買家/管理員
}
async function _errMarkAllFixed() {
  const local = markQuizErrorsFixed();
  let cloud = 0;
  try {
    if (_errBackend && _errIsAdmin()) {
      const snap = await _errBackend.db.collection("errorLogs")
        .where("fixed", "==", false).limit(50).get();
      const batch = _errBackend.db.batch();
      snap.forEach((d) => { batch.update(d.ref, { fixed: true, fixedAt: Date.now() }); cloud++; });
      if (cloud) await batch.commit();
      _errCloudOpen = 0;
    }
  } catch {}
  _errBadge();
  return { local, cloud };
}
function _errEsc(s) {
  return String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function _errBadge() {
  try {
    if (typeof document === "undefined" || !document.body) return;
    let btn = document.getElementById("quizErrBadge");
    if (!_errIsAdmin()) { if (btn) btn.remove(); return; }
    const localOpen = quizOpenErrorCount();
    const total = localOpen + (_errCloudOpen || 0);
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "quizErrBadge";
      btn.style.cssText = "position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;background:#7f1d1d;color:#fff;border:0;border-radius:999px;padding:8px 14px;font-size:14px;font-weight:700;box-shadow:0 4px 16px rgba(0,0,0,.4)";
      btn.onclick = _errPanel;
      document.body.appendChild(btn);
    }
    btn.textContent = "🐞 未處理錯誤 " + total + (_errCloudOpen != null ? "（本機 " + localOpen + "／雲端 " + _errCloudOpen + "）" : "（本機）");
    btn.style.display = total ? "" : "none";
  } catch {}
}
function _errPanel() {
  try {
    document.getElementById("quizErrPanel")?.remove();
    const open = quizErrorLogs().filter((r) => !r.fixed);
    const panel = document.createElement("div");
    panel.id = "quizErrPanel";
    panel.style.cssText = "position:fixed;inset:auto 12px calc(64px + env(safe-area-inset-bottom)) 12px;z-index:10000;background:#FFF7EC;color:#281A14;border-radius:16px;padding:16px;max-height:60vh;overflow:auto;box-shadow:0 8px 32px rgba(0,0,0,.45);font-size:14px;line-height:1.6";
    panel.innerHTML = "<b>🐞 錯誤日誌（管理員）未處理 " + open.length + " 筆（本機）"
      + (_errCloudOpen != null ? "／雲端 " + _errCloudOpen + " 筆" : "／雲端未查到（rules 未部署或離線）") + "</b>"
      + (open.length ? open.slice(0, 20).map((r) =>
          "<div style='border-top:1px solid #f0e2d0;padding:8px 0'>"
          + _errEsc(new Date(r.at).toLocaleString()) + "・" + _errEsc(r.action)
          + (r.code ? "・" + _errEsc(r.code) : "") + ((r.count || 1) > 1 ? "・×" + r.count : "")
          + "<br>" + _errEsc(r.message) + "<br><small>" + _errEsc(r.page) + "</small></div>").join("")
        : "<p>本機沒有未處理錯誤。</p>")
      + "<div style='display:flex;gap:8px;margin-top:12px'>"
      + "<button id='quizErrFixAll' style='flex:1;border:0;border-radius:12px;padding:12px;background:#FF7453;color:#fff;font-weight:700'>✅ 全部標記已修（清零）</button>"
      + "<button id='quizErrCopy' style='flex:1;border:2px solid #f0e2d0;border-radius:12px;padding:12px;background:#fff;font-weight:700'>複製日誌</button>"
      + "<button id='quizErrClose' style='border:2px solid #f0e2d0;border-radius:12px;padding:12px;background:#fff;font-weight:700'>關閉</button></div>";
    document.body.appendChild(panel);
    panel.querySelector("#quizErrClose").onclick = () => panel.remove();
    panel.querySelector("#quizErrFixAll").onclick = async () => { await _errMarkAllFixed(); panel.remove(); };
    panel.querySelector("#quizErrCopy").onclick = async () => {
      try { await navigator.clipboard.writeText(JSON.stringify(quizErrorLogs(), null, 2)); } catch {}
    };
  } catch {}
}

if (typeof window !== "undefined" && !window.__quizErrInstalled) {
  window.__quizErrInstalled = true;
  window.addEventListener("error", (e) => {
    if (e && e.message) logQuizError("window.onerror", e.error || e.message);
    else if (e && e.target && (e.target.src || e.target.href))
      logQuizError("resource load", new Error("resource failed: " + String(e.target.src || e.target.href).split(/[?#]/)[0]));
  }, true);
  window.addEventListener("unhandledrejection", (e) => logQuizError("unhandledrejection", e && e.reason));
  window.__quizErr = {
    list: quizErrorLogs, openCount: quizOpenErrorCount,
    markAllFixed: _errMarkAllFixed, log: logQuizError, flush: flushQuizErrorLogs,
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", _errBadge);
  else _errBadge();
}
