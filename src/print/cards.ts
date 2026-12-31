import { sortedContacts, type HandbookData, type PrintMode, type SupportedLang } from '../types';
import { esc } from '../utils';

export interface PrintCardOptions {
  mode: PrintMode;
  lang: SupportedLang;
  includeAccounts: boolean;
  includeVoiceNotice: boolean;
  readonlyHint: string;
}

export function buildPrintCardHTML(d: HandbookData, opts: PrintCardOptions): string {
  const p = d.profile;
  const contacts = sortedContacts(d);
  const isZh = opts.lang === 'zh-CN';
  const dateStr = new Date().toLocaleDateString();
  const disclaimer = isZh
    ? '仅作紧急信息参考，不是医疗/法律建议；语音仅信息记录；不含明文密码'
    : 'Informational only — NOT medical/legal advice; voice is informational only; no passwords';
  const voiceLine = isZh
    ? '🔊 语音说明由家人打开加密只读包播放（纸卡不印声音，无在线二维码）'
    : '🔊 Voice notes: family opens the encrypted read-only package to play (no online QR service)';

  const allergyText = p.allergies.length
    ? p.allergies.map((a) => `${a.name}${a.reaction ? `(${a.reaction})` : ''}`).join('；')
    : isZh ? '无已知记录' : 'None listed';
  const medText = p.medications.length
    ? p.medications.map((m) => `${m.name} ${m.dose} ${m.frequency}`.trim()).join('；')
    : isZh ? '无常用药记录' : 'None listed';

  if (opts.mode === 'wallet') {
    return `
      <div class="print-sheet wallet-sheet">
        <div class="wallet-card">
          <div>
            <h4>
              <span>${isZh ? '紧急联系卡 (正面)' : 'EMERGENCY CARD (FRONT)'}</span>
              <span>${esc(p.bloodType || '')}</span>
            </h4>
            <p><strong>${isZh ? '姓名' : 'Name'}:</strong> ${esc(p.name || '—')} ${p.birthDate ? `(${esc(p.birthDate)})` : ''}</p>
            <p><strong>${isZh ? '紧急联系人' : 'Emergency Contacts'}:</strong></p>
            <ul>
              ${contacts.slice(0, 3).map((c) => `<li>• ${esc(c.name)} (${esc(c.relation)}): <strong>${esc(c.phone)}</strong></li>`).join('') || '<li>—</li>'}
            </ul>
          </div>
          <p style="font-size:6.8pt; border-top:0.5pt solid #000; padding-top:1mm;">${esc(disclaimer)}</p>
        </div>
        <div class="wallet-card">
          <div>
            <h4><span>${isZh ? '医疗与提醒 (背面)' : 'MEDICAL & NOTE (BACK)'}</span><span>${esc(dateStr)}</span></h4>
            <p><strong>${isZh ? '过敏' : 'Allergies'}:</strong> ${esc(allergyText)}</p>
            <p><strong>${isZh ? '常用药' : 'Meds'}:</strong> ${esc(medText)}</p>
            <p><strong>${isZh ? '关键提醒' : 'Key Note'}:</strong> ${esc(p.keyReminder || '—')}</p>
            ${opts.includeVoiceNotice ? `<p style="font-size:7pt;"><strong>${esc(voiceLine)}</strong></p>` : ''}
          </div>
          <p style="font-size:6.8pt; border-top:0.5pt solid #000; padding-top:1mm;">${esc(opts.readonlyHint || disclaimer)}</p>
        </div>
      </div>
    `;
  }

  if (opts.mode === 'fridge') {
    return `
      <div class="print-sheet fridge-card">
        <h2>${isZh ? '🚨 家庭紧急信息卡（贴于冰箱醒目处）' : '🚨 HOME EMERGENCY CARD (FRIDGE)'}</h2>
        <div class="fridge-box">
          <strong>${isZh ? '姓名' : 'NAME'}:</strong> ${esc(p.name || '—')}
          &nbsp;&nbsp;|&nbsp;&nbsp;
          <strong>${isZh ? '血型' : 'BLOOD'}:</strong> ${esc(p.bloodType || '—')}
          ${p.birthDate ? `&nbsp;&nbsp;|&nbsp;&nbsp;<strong>${isZh ? '出生日期' : 'DOB'}:</strong> ${esc(p.birthDate)}` : ''}
        </div>
        <div class="fridge-box">
          <strong>${isZh ? '★ 紧急联系人（按优先级）' : '★ EMERGENCY CONTACTS'}</strong>
          <ul style="margin:2mm 0 0; padding-left:5mm;">
            ${contacts.map((c) => `<li><strong>${esc(c.name)}</strong> (${esc(c.relation)}) — <strong>${esc(c.phone)}</strong> ${c.note ? `[${esc(c.note)}]` : ''}</li>`).join('') || '<li>—</li>'}
          </ul>
        </div>
        <div class="fridge-box">
          <strong>${isZh ? '⚠️ 过敏史' : '⚠️ ALLERGIES'}:</strong> ${esc(allergyText)}<br/>
          <strong>${isZh ? '💊 常用药' : '💊 MEDICATIONS'}:</strong> ${esc(medText)}
        </div>
        <div class="fridge-box">
          <strong>${isZh ? '📌 关键提醒' : '📌 KEY REMINDER'}:</strong> ${esc(p.keyReminder || '—')}
        </div>
        ${opts.includeVoiceNotice ? `<div class="fridge-box"><strong>${esc(voiceLine)}</strong></div>` : ''}
        ${opts.readonlyHint ? `<div class="fridge-box"><strong>${isZh ? '🔒 只读电子档案提示' : '🔒 READ-ONLY ARCHIVE HINT'}:</strong> ${esc(opts.readonlyHint)}</div>` : ''}
        <div class="print-footer">
          <span>${esc(disclaimer)}</span>
          <span>${isZh ? '打印日期' : 'Printed'}: ${esc(dateStr)}</span>
        </div>
      </div>
    `;
  }

  return `
    <div class="print-sheet emergency-sheet">
      <h2>${isZh ? 'OpenLifeBinder 家庭应急与照护说明书（A4 急救完整版）' : 'OpenLifeBinder Family Emergency & Care Sheet (A4)'}</h2>
      <div class="emergency-section">
        <h3>1. ${isZh ? '基础信息与关键提醒' : 'Core Profile & Key Reminder'}</h3>
        <p><strong>${isZh ? '姓名' : 'Name'}:</strong> ${esc(p.name || '—')} | <strong>${isZh ? '出生日期' : 'DOB'}:</strong> ${esc(p.birthDate || '—')} | <strong>${isZh ? '血型' : 'Blood'}:</strong> ${esc(p.bloodType || '—')}</p>
        <p><strong>${isZh ? '关键提醒' : 'Key Reminder'}:</strong> ${esc(p.keyReminder || '—')}</p>
        ${opts.includeVoiceNotice ? `<p><strong>${esc(voiceLine)}</strong></p>` : ''}
      </div>

      <div class="emergency-section">
        <h3>2. ${isZh ? '紧急联系人' : 'Emergency Contacts'}</h3>
        <table class="print-table">
          <thead><tr><th>#</th><th>${isZh ? '姓名' : 'Name'}</th><th>${isZh ? '关系' : 'Relation'}</th><th>${isZh ? '电话' : 'Phone'}</th><th>${isZh ? '备注' : 'Note'}</th></tr></thead>
          <tbody>
            ${contacts.map((c) => `<tr><td>${esc(c.priority)}</td><td>${esc(c.name)}</td><td>${esc(c.relation)}</td><td><strong>${esc(c.phone)}</strong></td><td>${esc(c.note)}</td></tr>`).join('') || '<tr><td colspan="5">—</td></tr>'}
          </tbody>
        </table>
      </div>

      <div class="emergency-section">
        <h3>3. ${isZh ? '过敏与常用药（仅信息记录，不是医疗建议）' : 'Allergies & Medications (Not Medical Advice)'}</h3>
        <p><strong>${isZh ? '过敏' : 'Allergies'}:</strong> ${esc(allergyText)}</p>
        <p><strong>${isZh ? '常用药' : 'Medications'}:</strong> ${esc(medText)}</p>
      </div>

      <div class="emergency-section">
        <h3>4. ${isZh ? '证件与保险存放位置' : 'ID & Insurance Locations'}</h3>
        <table class="print-table">
          <thead><tr><th>${isZh ? '类型' : 'Type'}</th><th>${isZh ? '机构/提示' : 'Issuer / Hint'}</th><th>${isZh ? '存放位置' : 'Location'}</th><th>${isZh ? '联系/备注' : 'Contact / Note'}</th></tr></thead>
          <tbody>
            ${d.ids.map((x) => `<tr><td>${esc(x.type)}</td><td>${esc(x.numberHint)}</td><td>${esc(x.location)}</td><td>${esc(x.note)}</td></tr>`).join('')}
            ${d.insurance.map((x) => `<tr><td>${esc(x.type)}</td><td>${esc(x.provider)} ${esc(x.numberHint)}</td><td>${esc(x.location)}</td><td>${esc(x.contact)} ${esc(x.note)}</td></tr>`).join('')}
            ${d.ids.length + d.insurance.length === 0 ? '<tr><td colspan="4">—</td></tr>' : ''}
          </tbody>
        </table>
      </div>

      <div class="emergency-section">
        <h3>5. ${isZh ? '照护偏好、宠物与孩子安排' : 'Care Preferences, Pets & Children'}</h3>
        <p><strong>${isZh ? '照护偏好（仅意愿，非法律文件）' : 'Care Wishes (Non-Legal)'}:</strong> ${esc(d.care.preferences || '—')}</p>
        ${d.care.pets.length ? `<p><strong>${isZh ? '宠物' : 'Pets'}:</strong> ${d.care.pets.map((x) => `${esc(x.name)} / ${esc(x.feeding)} / ${esc(x.vet)} / ${esc(x.keyLocation)}`).join('；')}</p>` : ''}
        ${d.care.children.length ? `<p><strong>${isZh ? '孩子' : 'Children'}:</strong> ${d.care.children.map((x) => `${esc(x.name)} / ${esc(x.school)} / ${esc(x.contact)} / ${esc(x.pickup)}`).join('；')}</p>` : ''}
      </div>

      ${opts.includeAccounts ? `
        <div class="emergency-section">
          <h3>6. ${isZh ? '关键账户说明（无明文密码）' : 'Key Account Hints (No Passwords)'}</h3>
          <table class="print-table">
            <thead><tr><th>${isZh ? '服务' : 'Service'}</th><th>${isZh ? '账号提示' : 'User Hint'}</th><th>${isZh ? '去哪里找/找谁' : 'Where to Find'}</th><th>${isZh ? '恢复提示' : 'Recovery'}</th></tr></thead>
            <tbody>
              ${d.accounts.map((a) => `<tr><td>${esc(a.service)}</td><td>${esc(a.usernameHint)}</td><td>${esc(a.whereToFind)}</td><td>${esc(a.recoveryHint)}</td></tr>`).join('') || '<tr><td colspan="4">—</td></tr>'}
            </tbody>
          </table>
        </div>
      ` : ''}

      ${opts.readonlyHint ? `<p><strong>${isZh ? '只读包提示' : 'Read-Only Package Hint'}:</strong> ${esc(opts.readonlyHint)}</p>` : ''}

      <div class="print-footer">
        <span>${esc(disclaimer)}</span>
        <span>${isZh ? '更新于' : 'Updated'}: ${esc((d.meta.updatedAt || '').slice(0, 10))} | ${isZh ? '打印于' : 'Printed'}: ${esc(dateStr)}</span>
      </div>
    </div>
  `;
}
