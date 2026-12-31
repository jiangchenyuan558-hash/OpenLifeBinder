import type { EncryptedEnvelope } from '../types';
import { esc } from '../utils';

export function buildReadOnlyStandaloneHtml(encryptedBundle: EncryptedEnvelope, expiryReminder: string, minimalDefault: boolean): string {
  const bundleJson = JSON.stringify(encryptedBundle).replace(/</g, '\\u003c');
  const expirySafe = esc(expiryReminder || '');
  const isMin = Boolean(minimalDefault);
  const openScript = '<' + 'script>';
  const closeScript = '<' + '/script>';

  return `<!DOCTYPE html>
<html lang="zh-CN" data-senior="${isMin ? 'true' : 'false'}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>OpenLifeBinder · 家庭应急只读页 | Read-Only Emergency View</title>
<style>
  :root {
    --bg:#f4f6f9; --card:#fff; --text:#111827; --muted:#374151;
    --border:#94a3b8; --primary:#1e3a5f; --accent:#0f766e;
    --warn-bg:#fffbeb; --warn:#92400e; --danger:#991b1b; --danger-bg:#fee2e2;
    --fs:17px; --btn-h:48px;
  }
  html[data-senior="true"] {
    --bg:#ffffff; --card:#ffffff; --text:#000000; --muted:#111827;
    --border:#000000; --primary:#0b2545; --accent:#065f46;
    --warn-bg:#fef3c7; --warn:#78350f;
    --fs:22px; --btn-h:60px;
  }
  html[data-hc="true"] {
    --bg:#000; --card:#0a0a0a; --text:#fff; --muted:#f3f4f6;
    --border:#fff; --primary:#ffd60a; --accent:#38bdf8;
    --warn-bg:#241b00; --warn:#fde047; --danger:#ff6b6b; --danger-bg:#2a0a0a;
  }
  *, *::before, *::after { box-sizing:border-box; animation:none !important; transition:none !important; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; font-size:var(--fs); line-height:1.65; background:var(--bg); color:var(--text); }
  .banner { background:var(--warn-bg); color:var(--warn); padding:0.75rem 1rem; text-align:center; font-weight:800; border-bottom:2px solid var(--border); }
  .wrap { max-width:920px; margin:1.2rem auto 3rem; padding:0 1rem; }
  .card { background:var(--card); border:2.5px solid var(--border); border-radius:12px; padding:1.25rem; margin-bottom:1.1rem; }
  .bar { display:flex; flex-wrap:wrap; gap:0.55rem; justify-content:space-between; align-items:center; margin-bottom:1rem; }
  button, a.call-btn {
    display:inline-flex; align-items:center; justify-content:center; gap:0.45rem;
    min-height:var(--btn-h); padding:0.65rem 1.15rem; border-radius:10px;
    border:2px solid var(--border); background:var(--card); color:var(--text);
    font-weight:800; cursor:pointer; font-size:0.98rem; text-decoration:none;
  }
  .btn-primary { background:var(--primary); color:#fff; border-color:var(--primary); }
  .btn-accent { background:var(--accent); color:#fff; border-color:var(--accent); }
  html[data-hc="true"] .btn-primary, html[data-hc="true"] .btn-accent { color:#000; }
  input[type="password"] {
    width:100%; max-width:420px; min-height:var(--btn-h); padding:0.65rem 0.85rem;
    font-size:1.05rem; border:2px solid var(--border); border-radius:10px;
    background:var(--card); color:var(--text);
  }
  .hero-name { font-size:1.75em; font-weight:900; margin:0 0 0.4rem; }
  .blood-badge { display:inline-block; padding:0.2rem 0.8rem; border:2.5px solid var(--danger); background:var(--danger-bg); color:var(--danger); border-radius:999px; font-weight:900; margin-left:0.5rem; font-size:0.9em; }
  .reminder-box { background:var(--warn-bg); color:var(--warn); border:2.5px solid var(--warn); border-radius:10px; padding:0.9rem 1rem; font-weight:800; margin-top:0.6rem; }
  .contact-row { border:2px solid var(--border); border-radius:10px; padding:0.85rem 1rem; margin-bottom:0.7rem; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.6rem; }
  .voice-item { border:2px solid var(--border); border-radius:10px; padding:0.95rem 1rem; margin-bottom:0.8rem; }
  .voice-item audio { width:100%; margin-top:0.6rem; min-height:46px; }
  table { width:100%; border-collapse:collapse; margin-top:0.5rem; }
  th, td { border:1.5px solid var(--border); padding:0.5rem 0.65rem; text-align:left; vertical-align:top; }
  .hidden { display:none !important; }
  .err { color:#b91c1c; font-weight:800; margin-top:0.6rem; }
  .letter-box { border:2px solid var(--border); padding:0.9rem; border-radius:10px; margin-bottom:0.8rem; white-space:pre-wrap; }
  @media print { .no-print { display:none !important; } body { background:#fff !important; color:#000 !important; font-size:12pt !important; } .card { border:1.5pt solid #000; } }
</style>
</head>
<body>
  <div class="banner">⚠️ OpenLifeBinder 只读应急页（不可编辑）：不是医疗/法律建议；语音仅信息记录。 | Read-Only Emergency View: NOT medical/legal advice; voice notes are informational records only.</div>
  <div class="wrap">
    <div class="bar no-print">
      <strong>🔒 OpenLifeBinder 只读紧急档案</strong>
      <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        <button type="button" id="ro-senior">👴 老人大字 / Senior</button>
        <button type="button" id="ro-hc">高对比 / Contrast</button>
        <button type="button" id="ro-print" class="btn-primary hidden">🖨️ 打印 / Print</button>
      </div>
    </div>

    <div id="ro-unlock" class="card no-print">
      <h1 style="margin-top:0;">输入只读口令查看档案 / Enter Passcode</h1>
      <p><strong>👴 老人无需记密码：</strong>请由家人或照护者输入约定口令打开；本文件完全离线解密，不联网、不上传，解密后仅可查看、播放语音与打印，不可编辑。</p>
      ${expirySafe ? `<p><strong>建议更新提醒日期 / Review Date:</strong> ${expirySafe}</p>` : ''}
      <form id="ro-form">
        <label for="ro-pwd" style="display:block;font-weight:800;margin-bottom:0.45rem;">只读口令 / Passcode</label>
        <div style="display:flex; flex-wrap:wrap; gap:0.6rem; align-items:center;">
          <input id="ro-pwd" type="password" required autocomplete="off" />
          <button type="submit" class="btn-primary">🔓 解密查看 / Unlock</button>
        </div>
        <div id="ro-err" class="err hidden" role="alert"></div>
      </form>
    </div>

    <div id="ro-content" class="hidden"></div>
  </div>
${openScript}
(() => {
  'use strict';
  const ENCRYPTED_BUNDLE = ${bundleJson};
  const VOICE_LABELS = {
    emergencyNote: '紧急留言 / Emergency Message',
    medicationGuide: '用药说明 / Medication Instructions',
    itemLocations: '物品位置 / Item Locations',
    messageToFamily: '给家人的话 / Message to Family',
    petsAndChildren: '宠物与孩子安排 / Pets & Children'
  };
  const activeAudioUrls = [];

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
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
    if (!rows || !rows.length) { parent.appendChild(el('p', '无记录 / None')); return; }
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
    });
    tbl.appendChild(tbody);
    parent.appendChild(tbl);
  }

  function renderReadOnly(data) {
    activeAudioUrls.forEach(u => URL.revokeObjectURL(u));
    activeAudioUrls.length = 0;
    const root = document.getElementById('ro-content');
    root.textContent = '';

    // 1. Minimalist Core Profile (Name, Blood Type, Key Reminder)
    if (data.profile) {
      const p = data.profile;
      const s = addSection(root, '1. 紧急核心信息 / Emergency Summary');
      const hero = el('div', null, 'hero-name');
      hero.appendChild(el('span', p.name || '未填姓名 / Unnamed'));
      if (p.bloodType) {
        hero.appendChild(el('span', '血型 / Blood: ' + p.bloodType, 'blood-badge'));
      }
      s.appendChild(hero);
      if (p.birthDate) s.appendChild(el('p', '出生日期 / DOB: ' + p.birthDate));
      const rem = el('div', '📌 关键提醒 / Key Reminder: ' + (p.keyReminder || '—'), 'reminder-box');
      s.appendChild(rem);
    }

    // 2. Emergency Contacts with one-tap tel: buttons
    if (data.emergencyContacts) {
      const s = addSection(root, '2. 紧急联系人 / Emergency Contacts');
      if (!data.emergencyContacts.length) {
        s.appendChild(el('p', '无记录 / None'));
      } else {
        data.emergencyContacts.forEach((c, idx) => {
          const row = el('div', null, 'contact-row');
          const info = el('div');
          info.appendChild(el('strong', '#' + (c.priority || idx + 1) + ' ' + (c.name || '—') + (c.relation ? '（' + c.relation + '）' : '')));
          if (c.note) info.appendChild(el('div', c.note));
          row.appendChild(info);
          if (c.phone) {
            const callLink = el('a', '📞 ' + c.phone, 'call-btn btn-primary');
            callLink.href = 'tel:' + String(c.phone).replace(/[^0-9+*#]/g, '');
            row.appendChild(callLink);
          }
          s.appendChild(row);
        });
      }
    }

    // 3. Allergies & Medications
    if (data.allergies || data.medications) {
      const s = addSection(root, '3. 过敏与常用药 / Allergies & Medications');
      s.appendChild(el('p', '⚠️ 仅信息记录，不是医疗/法律建议。 / Informational only, NOT medical advice.'));
      if (data.allergies) {
        s.appendChild(el('h3', '⚠️ 过敏史 / Allergies'));
        addTable(s, ['过敏原 / Allergen', '反应 / Reaction', '备注 / Note'], data.allergies.map(a => [a.name, a.reaction, a.note]));
      }
      if (data.medications) {
        s.appendChild(el('h3', '💊 常用药 / Medications'));
        addTable(s, ['药名 / Medication', '剂量 / Dose', '频率 / Frequency', '备注 / Note'], data.medications.map(m => [m.name, m.dose, m.frequency, m.note]));
      }
    }

    // 4. Local Encrypted Voice Notes (Big Play Buttons, strictly offline)
    if (data.voiceNotes && data.voiceNotes.length) {
      const s = addSection(root, '4. 🎙️ 语音说明 / Voice Notes（仅信息记录）');
      const allAudioEls = [];
      data.voiceNotes.forEach(v => {
        const box = el('div', null, 'voice-item');
        const label = VOICE_LABELS[v.slot] || v.slot;
        box.appendChild(el('strong', label + '  (' + fmtDur(v.durationSec) + ')'));
        const bytes = b64ToBytes(v.audioBase64);
        const blob = new Blob([bytes], { type: v.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        activeAudioUrls.push(url);

        const audio = document.createElement('audio');
        audio.controls = true;
        audio.preload = 'metadata';
        audio.src = url;
        allAudioEls.push(audio);

        const playBtn = el('button', '🔊 播放语音 / Play (' + fmtDur(v.durationSec) + ')', 'btn-accent no-print');
        playBtn.type = 'button';
        playBtn.style.marginTop = '0.55rem';
        playBtn.style.width = '100%';
        playBtn.addEventListener('click', () => {
          if (audio.paused) {
            allAudioEls.forEach(a => { if (a !== audio) a.pause(); });
            audio.play().catch(() => {});
          } else {
            audio.pause();
          }
        });
        audio.addEventListener('play', () => { playBtn.textContent = '⏸️ 暂停播放 / Pause'; });
        audio.addEventListener('pause', () => { playBtn.textContent = '🔊 播放语音 / Play (' + fmtDur(v.durationSec) + ')'; });
        audio.addEventListener('ended', () => { playBtn.textContent = '🔊 播放语音 / Play (' + fmtDur(v.durationSec) + ')'; });

        box.appendChild(playBtn);
        box.appendChild(audio);
        s.appendChild(box);
      });
    }

    // Optional extra sections (only present if exported in non-minimal mode)
    if (!data.minimalSeniorView) {
      if (data.ids || data.insurance) {
        const s = addSection(root, '证件与保险存放位置 / IDs & Insurance');
        if (data.ids) {
          s.appendChild(el('h3', '证件 / IDs'));
          addTable(s, ['类型 / Type', '编号提示 / Hint', '存放位置 / Location', '备注 / Note'], data.ids.map(x => [x.type, x.numberHint, x.location, x.note]));
        }
        if (data.insurance) {
          s.appendChild(el('h3', '保险 / Insurance'));
          addTable(s, ['类型 / Type', '机构 / Provider', '编号提示 / Hint', '存放位置 / Location', '联系 / Contact', '备注 / Note'],
            data.insurance.map(x => [x.type, x.provider, x.numberHint, x.location, x.contact, x.note]));
        }
      }

      if (data.accounts) {
        const s = addSection(root, '关键账户说明 / Account Hints（不含明文密码）');
        addTable(s, ['服务 / Service', '用户名提示 / User Hint', '去哪里找 / Where to Find', '恢复提示 / Recovery', '备注 / Note'],
          data.accounts.map(a => [a.service, a.usernameHint, a.whereToFind, a.recoveryHint, a.note]));
      }

      if (data.care) {
        const s = addSection(root, '照护偏好、宠物与孩子 / Care, Pets & Children（非法律文件）');
        s.appendChild(el('p', '照护偏好 / Wishes: ' + (data.care.preferences || '—')));
        if (data.care.pets && data.care.pets.length) {
          s.appendChild(el('h3', '宠物 / Pets'));
          addTable(s, ['名字 / Name', '喂食 / Feeding', '兽医 / Vet', '钥匙位置 / Key'], data.care.pets.map(x => [x.name, x.feeding, x.vet, x.keyLocation]));
        }
        if (data.care.children && data.care.children.length) {
          s.appendChild(el('h3', '孩子 / Children'));
          addTable(s, ['姓名 / Name', '学校 / School', '联系人 / Contact', '接送 / Pickup'], data.care.children.map(x => [x.name, x.school, x.contact, x.pickup]));
        }
      }

      if (data.letters && data.letters.length) {
        const s = addSection(root, '给家人的信 / Letters（非法律遗嘱）');
        const today = new Date().toISOString().slice(0, 10);
        data.letters.forEach(l => {
          const box = el('div', null, 'letter-box');
          box.appendChild(el('h3', l.title || '无标题 / Untitled'));
          if (l.unlockType === 'date' && l.unlockValue && today < l.unlockValue) {
            box.appendChild(el('p', '⏳ 设定开启日期 / Scheduled Date: ' + l.unlockValue));
            const revealBtn = el('button', '仍需提前查看 / Reveal Anyway');
            revealBtn.type = 'button';
            revealBtn.addEventListener('click', () => {
              revealBtn.remove();
              box.appendChild(el('div', l.content));
            });
            box.appendChild(revealBtn);
          } else {
            if (l.unlockType === 'event' && l.unlockValue) {
              box.appendChild(el('p', '📌 触发说明 / Condition: ' + l.unlockValue));
            }
            box.appendChild(el('div', l.content));
          }
          s.appendChild(box);
        });
      }
    }

    const meta = addSection(root, '档案信息 / Metadata');
    meta.appendChild(el('p', '导出时间 / Exported: ' + (data.exportedAt || '—') + (data.expiryReminder ? ' | 更新提醒 / Review By: ' + data.expiryReminder : '')));
    meta.appendChild(el('p', '⚠️ 本页为只读应急档案，不可编辑。不是医疗/法律建议；语音仅信息记录。'));
  }

  document.getElementById('ro-senior').addEventListener('click', () => {
    document.documentElement.dataset.senior = document.documentElement.dataset.senior === 'true' ? 'false' : 'true';
  });
  document.getElementById('ro-hc').addEventListener('click', () => {
    document.documentElement.dataset.hc = document.documentElement.dataset.hc === 'true' ? 'false' : 'true';
  });
  document.getElementById('ro-print').addEventListener('click', () => window.print());

  window.addEventListener('pagehide', () => {
    activeAudioUrls.forEach(u => URL.revokeObjectURL(u));
    activeAudioUrls.length = 0;
  });

  document.getElementById('ro-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('ro-err');
    err.classList.add('hidden');
    const pwd = document.getElementById('ro-pwd').value;
    try {
      const salt = b64ToBytes(ENCRYPTED_BUNDLE.salt);
      const iv = b64ToBytes(ENCRYPTED_BUNDLE.iv);
      const ct = b64ToBytes(ENCRYPTED_BUNDLE.ciphertext);
      const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveKey']);
      const aesKey = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: ENCRYPTED_BUNDLE.iterations, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
      const payload = JSON.parse(new TextDecoder().decode(plainBuf));
      renderReadOnly(payload);
      document.getElementById('ro-unlock').classList.add('hidden');
      document.getElementById('ro-content').classList.remove('hidden');
      document.getElementById('ro-print').classList.remove('hidden');
      document.getElementById('ro-pwd').value = '';
    } catch (_) {
      err.textContent = '口令错误，无法解密文字或语音。 / Wrong passcode, cannot decrypt text or audio.';
      err.classList.remove('hidden');
    }
  });
})();
${closeScript}
</body>
</html>`;
}
