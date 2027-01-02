// 同源 auth 代理（2027-01-02）：把本站 /__/auth/* 代理到 Firebase
// kaibo-license.firebaseapp.com，讓 authDomain 用本站網域，登入回呼同源，
// 避開 iOS Safari 跨站儲存分割。只代理 auth handler 路徑，不代理其他。
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const target = "https://kaibo-license.firebaseapp.com" + url.pathname + url.search;
  const init = {
    method: context.request.method,
    headers: context.request.headers,
    redirect: "manual",
  };
  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    init.body = context.request.body;
  }
  return fetch(target, init);
}
