// 一人一碼「輸入碼即開」前端（2026-12-28 改版，拿掉信箱登入連結）
// Firebase 匿名登入（背景自動，使用者無感）+ Firestore 規則強制一人一碼：
// 輸入解鎖碼即綁本裝置（上限 1 台），本裝置記住解鎖、下次自動開。
// 碼本身即憑證（文件 ID = sha256(碼)，不知道碼猜不到文件）。
// 誠實限制：規則版擋一般轉傳（裝置超限被拒）；拿到碼的人只能在 1 台使用、
// 可移除舊裝置；高手可繞（裝置 ID 前端產生、金鑰被有權益者讀出外流）。

export const FIREBASE_CONFIG = {"apiKey":"AIzaSyCYxmOS4zaGVy8uBFR8JvQZR--twzbXzUw","authDomain":"kaibo-license.firebaseapp.com","projectId":"kaibo-license","storageBucket":"kaibo-license.firebasestorage.app","messagingSenderId":"416745967426","appId":"1:416745967426:web:e5b9ba675ffecd57ef42db"};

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
    this._signInPromise = this._doSignInProvider(provider)
      .finally(() => { this._signInPromise = null; });
    return this._signInPromise;
  }
  async _doSignInProvider(provider) {
    await this._ready;
    if (this._anonPromise) { try { await this._anonPromise; } catch {} }
    const cur = this.auth.currentUser;
    try {
      if (cur && cur.isAnonymous) await cur.linkWithPopup(provider);
      else await this.auth.signInWithPopup(provider);
    } catch (e) {
      const code = e && e.code;
      if (code === "auth/credential-already-in-use"
          || code === "auth/account-exists-with-different-credential") {
        // 此帳號已存在（例如先用 Google 綁過、這次點 Apple，或反之）：
        // 改登入既有帳號。Apple 的 e.credential 重用常被拒
        // auth/invalid-credential（授權碼已用過），失敗就重新開一次
        // popup 拿新授權，不把 invalid 英文錯誤丟給買家。
        let recovered = false;
        if (e.credential) {
          try { await this.auth.signInWithCredential(e.credential); recovered = true; }
          catch (e2) {
            if (!/invalid-credential|invalid-verification|credential-already-in-use/.test(e2.code || ""))
              throw friendlyError(e2);
          }
        }
        if (!recovered) {
          try { await this.auth.signInWithPopup(provider); }
          catch (e3) { throw friendlyError(e3); }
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
    localStorage.removeItem(this._hashKey());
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
      if (lic.status === "active" && lic.email && lic.uid !== user.uid) {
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
  async redeem(code) {
    if (!normCode(code)) throw new Error("請輸入解鎖碼");
    await this.ensureAuth();
    const hash = await codeHash(code);
    let v;
    try { v = await this._activate(hash); }
    catch (e) { throw friendlyError(e); }
    if (v.ok || v.reason === "device-limit")
      localStorage.setItem(this._hashKey(), hash); // 記住本裝置，下次自動開
    return v;
  }
  async verify() {
    await this.ensureAuth();
    const hash = this._storedHash();
    if (hash) {
      try { return await this._activate(hash); }
      catch (e) { return { ok: false, reason: "no-license" }; }
    }
    // 舊版信箱登入使用者：以 uid 查既有授權，查到就記住
    const user = this.auth.currentUser;
    if (user && !user.isAnonymous) {
      const q = await this.db.collection("licenses")
        .where("uid", "==", user.uid).where("product", "==", this.product).get();
      const doc = q.docs.find((d) => d.data().status === "active");
      if (doc) {
        localStorage.setItem(this._hashKey(), doc.id);
        return this._activate(doc.id);
      }
    }
    return { ok: false, reason: "no-license" };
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
    const hash = this._storedHash();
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
  try { if (typeof window !== 'undefined' && window.__kaiboErrorLog) window.__kaiboErrorLog.record('auth', String((e && e.code) || 'auth-error'), 'license-client.js', 0); } catch (_) {}
  const s = String((e && (e.code || e.message)) || e || "");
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
