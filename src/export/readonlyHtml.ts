import type { EncryptedEnvelope } from '../types';
import { esc } from '../utils';

export function buildReadOnlyStandaloneHtml(encryptedBundle: EncryptedEnvelope, expiryReminder: string): string {
  const bundleJson = JSON.stringify(encryptedBundle).replace(/</g, '\\u003c');
  const expirySafe = esc(expiryReminder || '');
  const openScript = '<' + 'script>';
  const closeScript = '<' + '/script>';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>家庭应急只读档案 | Read-Only Emergency Package</title>
<style>
  :root { --bg:#f4f6f9; --card:#fff; --text:#111827; --border:#cbd5e1; --primary:#1e3a5f; --warn-bg:#fffbeb; --warn:#92400e; --fs:16px; }
  html[data-large="true"] { --fs:20px; }
  html[data-hc="true"] { --bg:#000; --card:#0a0a0a; --text:#fff; --border:#fff; --primary:#ffd60a; --warn-bg:#241b00; --warn:#fde047; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; font-size:var(--fs); line-height:1.6; background:var(--bg); color:var(--text); }
  .banner { background:var(--warn-bg); color:var(--warn); padding:0.6rem 1rem; text-align:center; font-weight:700; border-bottom:1px solid var(--border); }
  .wrap { max-width:900px; margin:1.25rem auto 3rem; padding:0 1rem; }
  .card { background:var(--card); border:1.5px solid var(--border); border-radius:10px; padding:1.25rem; margin-bottom:1rem; }
  .bar { display:flex; flex-wrap:wrap; gap:0.5rem; justify-content:space-between; align-items:center; margin-bottom:1rem; }
  button { padding:0.5rem 0.9rem; border-radius:8px; border:1.5px solid var(--border); background:var(--card); color:var(--text); font-weight:600; cursor:pointer; font-size:0.95rem; }
  .btn-primary { background:var(--primary); color:#fff; border-color:var(--primary); }
  html[data-hc="true"] .btn-primary { color:#000; }
  input[type="password"] { width:100%; max-width:360px; padding:0.6rem; font-size:1rem; border:1.5px solid var(--border); border-radius:8px; background:var(--card); color:var(--text); }
  table { width:100%; border-collapse:collapse; margin-top:0.5rem; }
  th, td { border:1px solid var(--border); padding:0.45rem 0.6rem; text-align:left; vertical-align:top; }
  .hidden { display:none !important; }
  .err { color:#b91c1c; font-weight:700; margin-top:0.5rem; }
  .letter-box { border:1px solid var(--border); padding:0.85rem; border-radius:8px; margin-bottom:0.75rem; white-space:pre-wrap; }
  @media print { .no-print { display:none !important; } body { background:#fff !important; color:#000 !important; } .card { border:1pt solid #000; } }
</style>
</head>
<body>
  <div class="banner">⚠️ 只读应急档案（不可编辑）：仅供参考，不是医疗诊断/治疗建议，也不是法律文件或正式遗嘱。 | Read-Only Emergency Archive: NOT medical or legal advice.</div>
  <div class="wrap">
<div class="bar no-print">
  <strong>🔒 家庭应急只读包 / Read-Only Package</strong>
  <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
    <button type="button" id="ro-large">大字 / Large</button>
    <button type="button" id="ro-hc">高对比 / Contrast</button>
    <button type="button" id="ro-print" class="btn-primary hidden">打印 / Print</button>
  </div>
</div>

<div id="ro-unlock" class="card no-print">
  <h1 style="margin-top:0;">输入口令查看只读档案 / Enter Passcode</h1>
  ${expirySafe ? `<p><strong>更新提醒日期 / Review Date:</strong> ${expirySafe}</p>` : ''}
  <p>本文件完全离线解密，不发起任何网络请求，解密后仅可查看和打印，不可修改。</p>
  <form id="ro-form">
    <label for="ro-pwd" style="display:block;font-weight:700;margin-bottom:0.4rem;">只读口令 / Passcode</label>
    <input id="ro-pwd" type="password" required autocomplete="off" />
    <button type="submit" class="btn-primary" style="margin-left:0.5rem;">解密查看 / Decrypt</button>
    <div id="ro-err" class="err hidden" role="alert"></div>
  </form>
</div>

<div id="ro-content" class="hidden"></div>
  </div>
${openScript}
(() => {
  'use strict';
  const ENCRYPTED_BUNDLE = ${bundleJson};

  function b64ToBytes(b64) {
const bin = atob(b64);
const out = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
return out;
  }

  function el(tag, text, cls) {
const node = document.createElement(tag);
if (text != null) node.textContent = String(text);
if (cls) node.className = cls;
return node;
  }

  function addSection(root, title) {
const card = el('section', null, 'card');
card.appendChild(el('h2', title));
root.appendChild(card);
return card;
  }

  function addTable(parent, headers, rows) {
if (!rows || !rows.length) { parent.appendChild(el('p', '—')); return; }
const tbl = document.createElement('table');
const thead = document.createElement('thead');
const trh = document.createElement('tr');
headers.forEach(h => trh.appendChild(el('th', h)));
thead.appendChild(trh);
tbl.appendChild(thead);
const tbody = document.createElement('tbody');
rows.forEach(r => {
  const tr = document.createElement('tr');
  r.forEach(cell => tr.appendChild(el('td', cell || '—')));
  tbody.appendChild(tr);
}
