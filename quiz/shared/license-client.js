// 一人一碼「規則版」正式前端（2026-12-21 發布）
// Firebase compat SDK + Email 連結登入（免密碼）+ Firestore 規則強制一人一碼：
// 碼綁信箱、最多 2 台裝置、同碼第二人兌換被拒、題庫金鑰只有權益有效者可讀。
// 誠實限制：規則版擋一般轉傳；高手可繞（裝置 ID 前端產生、帳號整組借人、
// 金鑰被有權益者讀出外流）。真防外流需 Blaze + Cloud Functions。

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
    // 等 auth 狀態恢復（重載時 currentUser 一開始是 null，不能直接判未登入）
    this._ready = new Promise((resolve) => {
      const off = this.auth.onAuthStateChanged(() => { off(); resolve(); });
    });
  }
  currentUser() {
    const u = this.auth.currentUser;
    return u ? { email: u.email, uid: u.uid } : null;
  }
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
  async signOut() { await this.auth.signOut(); }

  async redeem(code) {
    await this._ready;
    const user = this.auth.currentUser;
    if (!user) throw new Error("請先用信箱登入，再兌換解鎖碼");
    const hash = await codeHash(code);
    const licRef = this.db.collection("licenses").doc(hash);
    // 第一段：交易內只綁定授權（規則情況一 unused -> active）
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(licRef);
      if (!snap.exists) throw new Error("解鎖碼不正確，請確認後再輸入一次");
      const lic = snap.data();
      if (lic.product !== this.product)
        throw new Error("這組解鎖碼不是這個產品的，請確認購買的商品");
      if (lic.status === "revoked") throw new Error("此解鎖碼已停用，請聯絡賣家");
      if (lic.uid && lic.uid !== user.uid)
        throw new Error("此解鎖碼已被其他帳號綁定，無法轉用（一人一碼）");
      if (lic.status === "unused") {
        tx.update(licRef, {
          status: "active", uid: user.uid, email: user.email,
          redeemedAt: this.FV.serverTimestamp(),
          expiresAt: lic.durationDays == null ? null
            : firebase.firestore.Timestamp.fromMillis(Date.now() + lic.durationDays * DAY),
          devices: { [deviceId()]: {
            firstSeen: firebase.firestore.Timestamp.now(),
            label: navigator.userAgent.slice(0, 60) } },
        });
      }
    });
    // 第二段：授權已生效後再寫權益索引（規則以 get() 回查授權，
    // 若與綁定放同一交易，規則看到的是交易前 uid=null 會拒絕）
    await this.db.collection("entitlements").doc(`${user.uid}_${this.product}`).set({
      uid: user.uid, email: user.email, product: this.product,
      licenseHash: hash, createdAt: this.FV.serverTimestamp(),
    });
    return this.verify();
  }

  async _myLicense() {
    const user = this.auth.currentUser;
    const q = await this.db.collection("licenses")
      .where("uid", "==", user.uid).where("product", "==", this.product).get();
    return q.docs.find((d) => d.data().status === "active") || null;
  }
  async verify() {
    await this._ready;
    if (!this.auth.currentUser) return { ok: false, reason: "not-logged-in" };
    const doc = await this._myLicense();
    if (!doc) return { ok: false, reason: "no-license" };
    const lic = doc.data();
    const expiresAt = lic.expiresAt ? lic.expiresAt.toMillis() : null;
    if (expiresAt && expiresAt <= Date.now())
      return { ok: false, reason: "expired", expiresAt };
    const dev = deviceId();
    if (!lic.devices[dev]) {
      if (Object.keys(lic.devices).length >= lic.maxDevices)
        return { ok: false, reason: "device-limit",
                 devices: Object.keys(lic.devices), maxDevices: lic.maxDevices, expiresAt };
      await doc.ref.update({ [`devices.${dev}`]: {
        firstSeen: firebase.firestore.Timestamp.now(),
        label: navigator.userAgent.slice(0, 60) } });
      lic.devices[dev] = true;
    }
    return { ok: true, expiresAt, devices: Object.keys(lic.devices),
             maxDevices: lic.maxDevices, currentDevice: dev };
  }
  async removeDevice(oldDeviceId) {
    const doc = await this._myLicense();
    if (!doc) throw new Error("找不到授權");
    await doc.ref.update({ [`devices.${oldDeviceId}`]: this.FV.delete() });
    return this.verify();
  }
  async contentKey() {
    const snap = await this.db.collection("contentKeys").doc(this.product).get();
    if (!snap.exists) throw new Error("尚未開通此科目");
    return snap.data().key;
  }
}

export function createLicenseClient(product) {
  return new FirebaseBackend(product, FIREBASE_CONFIG);
}

export const REASON_TEXT = {
  "not-logged-in": "請先用購買時留的信箱登入",
  "no-license": "此帳號尚未兌換解鎖碼，請輸入購買後收到的一人一碼",
  "expired": "使用期限已到期，續購後輸入新的一人一碼即可繼續",
  "device-limit": "已綁定 2 台裝置（上限）。換機請先移除一台舊裝置，再重新開啟",
};
export const fmtExpiry = (ts) => ts
  ? `使用期限至 ${new Date(ts).toLocaleDateString("zh-TW")}`
  : "永久使用（無到期日）";
