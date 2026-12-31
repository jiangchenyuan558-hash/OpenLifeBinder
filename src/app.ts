import {
  VOICE_SLOTS,
  createEmptyHandbook,
  isEmergencyCardComplete,
  normalizeHandbookData,
  sortedContacts,
  type BackupHandbookData,
  type EmbeddedVoiceExport,
  type EncryptedEnvelope,
  type HandbookData,
  type PrintMode,
  type ReadOnlyPayload,
  type SupportedLang,
  type TabId,
  type VoiceMetaItem,
  type VoiceSlotId,
} from './types';
import {
  PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  decryptBinaryWithKey,
  decryptPayloadWithPassword,
  deriveAesKey,
  encryptBinaryWithKey,
  encryptPayload,
  generateSalt,
} from './crypto/vaultCrypto';
import {
  PREF_KEY,
  idbDeleteVoice,
  idbGetAllVoices,
  idbGetVault,
  idbGetVoice,
  idbPutVault,
  idbPutVoice,
  wipeAllLocalData,
} from './storage/vaultDb';
import {
  beginLocalVoiceCapture,
  isVoiceRecordingSupported,
  type ActiveRecordingHandle,
} from './voice/recorder';
import { translate } from './i18n/messages';
import { buildPrintCardHTML } from './print/cards';
import { buildReadOnlyStandaloneHtml } from './export/readonlyHtml';
import { downloadTextFile, esc, formatBytes, formatDuration } from './utils';

interface AppState {
  lang: SupportedLang;
  seniorMode: boolean;
  largeText: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  hasVault: boolean;
  unlocked: boolean;
  cryptoKey: CryptoKey | null;
  saltBytes: Uint8Array | null;
  iterations: number;
  data: HandbookData | null;
  voiceIndex: Partial<Record<VoiceSlotId, VoiceMetaItem>>;
  voiceAudioUrls: Partial<Record<VoiceSlotId, string>>;
  recordingSlot: VoiceSlotId | null;
  recordingHandle: ActiveRecordingHandle | null;
  recordingElapsedSec: number;
  activeTab: TabId;
  printMode: PrintMode;
  printIncludeAccounts: boolean;
  printIncludeVoiceNotice: boolean;
  printReadonlyHint: string;
  roMinimalMode: boolean;
  roIncludeVoice: boolean;
}

const state: AppState = {
  lang: 'zh-CN',
  seniorMode: false,
  largeText: false,
  highContrast: false,
  reducedMotion: false,
  hasVault: false,
  unlocked: false,
  cryptoKey: null,
  saltBytes: null,
  iterations: PBKDF2_ITERATIONS,
  data: null,
  voiceIndex: {},
  voiceAudioUrls: {},
  recordingSlot: null,
  recordingHandle: null,
  recordingElapsedSec: 0,
  activeTab: 'dashboard',
  printMode: 'wallet',
  printIncludeAccounts: false,
  printIncludeVoiceNotice: true,
  printReadonlyHint: '',
  roMinimalMode: true,
  roIncludeVoice: false,
};

let toastTimer: number | undefined;

function t(key: string): string {
  return translate(state.lang, key);
}

function showToast(msg: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), 3600);
}

function revokeAllVoiceUrls(): void {
  (Object.keys(state.voiceAudioUrls) as VoiceSlotId[]).forEach((slot) => {
    const url = state.voiceAudioUrls[slot];
    if (url) URL.revokeObjectURL(url);
  });
  state.voiceAudioUrls = {};
}

function stopActiveRecording(discard = false): void {
  if (state.recordingHandle) {
    state.recordingHandle.stop(discard);
    if (discard) {
      state.recordingHandle = null;
      state.recordingSlot = null;
      state.recordingElapsedSec = 0;
    }
  }
}

function voiceCount(): number {
  return Object.keys(state.voiceIndex).length;
}

function totalVoiceSizeBytes(): number {
  return Object.values(state.voiceIndex).reduce((acc, v) => acc + (v ? v.sizeBytes : 0), 0);
}

async function refreshVoiceIndex(): Promise<void> {
  const all = await idbGetAllVoices();
  const map: Partial<Record<VoiceSlotId, VoiceMetaItem>> = {};
  all.forEach((v) => {
    map[v.slot] = {
      slot: v.slot,
      mimeType: v.mimeType,
      durationSec: v.durationSec,
      sizeBytes: v.sizeBytes,
      recordedAt: v.recordedAt,
    };
  });
  state.voiceIndex = map;
  if (state.data) {
    state.data.voiceMeta = Object.values(map).filter((x): x is VoiceMetaItem => Boolean(x));
  }
}

function loadPrefs(): void {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AppState>;
      if (p.lang === 'en' || p.lang === 'zh-CN') state.lang = p.lang;
      state.seniorMode = Boolean(p.seniorMode);
      state.largeText = Boolean(p.largeText);
      state.highContrast = Boolean(p.highContrast);
      state.reducedMotion = Boolean(p.reducedMotion);
    }
  } catch {
    // ignore
  }
  applyA11y();
}

function savePrefs(): void {
  try {
    localStorage.setItem(
      PREF_KEY,
      JSON.stringify({
        lang: state.lang,
        seniorMode: state.seniorMode,
        largeText: state.largeText,
        highContrast: state.highContrast,
        reducedMotion: state.reducedMotion,
      })
    );
  } catch {
    // ignore
  }
}

function applyA11y(): void {
  document.documentElement.lang = state.lang;
  document.documentElement.dataset.seniorMode = String(state.seniorMode);
  document.documentElement.dataset.largeText = String(state.largeText || state.seniorMode);
  document.documentElement.dataset.highContrast = String(state.highContrast);
  document.documentElement.dataset.reducedMotion = String(state.reducedMotion || state.seniorMode);

  const smBtn = document.getElementById('btn-senior-mode');
  const ltBtn = document.getElementById('btn-large-text');
  const hcBtn = document.getElementById('btn-high-contrast');
  if (smBtn) {
    smBtn.setAttribute('aria-pressed', String(state.seniorMode));
    smBtn.className = state.seniorMode ? 'btn-sm btn-primary' : 'btn-sm';
  }
  if (ltBtn) ltBtn.setAttribute('aria-pressed', String(state.largeText || state.seniorMode));
  if (hcBtn) hcBtn.setAttribute('aria-pressed', String(state.highContrast));

  document.getElementById('senior-mode-banner')?.classList.toggle('hidden', !state.seniorMode);

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (k) el.textContent = t(k);
  });
}

async function persistCurrentData(): Promise<void> {
  if (!state.unlocked || !state.cryptoKey || !state.saltBytes || !state.data) return;
  state.data.meta.updatedAt = new Date().toISOString();
  state.data.meta.language = state.lang;
  state.data.voiceMeta = Object.values(state.voiceIndex).filter((x): x is VoiceMetaItem => Boolean(x));
  const encrypted = await encryptPayload(state.data, state.cryptoKey, state.saltBytes, state.iterations);
  await idbPutVault(encrypted);
  showToast(t('savedOk'));
}

function renderAuthView(): void {
  stopActiveRecording(true);
  revokeAllVoiceUrls();
  document.getElementById('view-auth')?.classList.remove('hidden');
  document.getElementById('view-app')?.classList.add('hidden');
  document.getElementById('btn-lock')?.classList.add('hidden');

  const heading = document.getElementById('auth-heading')!;
  const sub = document.getElementById('auth-subtitle')!;
  const confirmWrap = document.getElementById('auth-confirm-wrap')!;
  const submitBtn = document.getElementById('auth-submit-btn')!;
  const wipeBtn = document.getElementById('btn-wipe-from-auth')!;
  const errBox = document.getElementById('auth-error')!;
  const pwdInput = document.getElementById('auth-password') as HTMLInputElement;
  const pwd2Input = document.getElementById('auth-password-confirm') as HTMLInputElement;

  errBox.classList.add('hidden');
  pwdInput.value = '';
  pwd2Input.value = '';

  if (state.hasVault) {
    heading.textContent = t('authTitleUnlock');
    sub.textContent = t('authSubUnlock');
    confirmWrap.classList.add('hidden');
    pwd2Input.required = false;
    submitBtn.textContent = t('unlockVaultBtn');
    wipeBtn.classList.remove('hidden');
  } else {
    heading.textContent = t('authTitleCreate');
    sub.textContent = t('authSubCreate');
    confirmWrap.classList.remove('hidden');
    pwd2Input.required = true;
    submitBtn.textContent = t('createVaultBtn');
    wipeBtn.classList.add('hidden');
  }
}

async function handleAuthSubmit(e: SubmitEvent): Promise<void> {
  e.preventDefault();
  const errBox = document.getElementById('auth-error')!;
  errBox.classList.add('hidden');
  const pwdInput = document.getElementById('auth-password') as HTMLInputElement;
  const pwd2Input = document.getElementById('auth-password-confirm') as HTMLInputElement;
  const pwd = pwdInput.value;
  const pwd2 = pwd2Input.value;

  if (!pwd || pwd.length < 6) {
    errBox.textContent = t('pwdTooShort');
    errBox.classList.remove('hidden');
    return;
  }

  const submitBtn = document.getElementById('auth-submit-btn') as HTMLButtonElement;
  submitBtn.disabled = true;
  try {
    if (!state.hasVault) {
      if (pwd !== pwd2) {
        errBox.textContent = t('pwdMismatch');
        errBox.classList.remove('hidden');
        return;
      }
      const salt = generateSalt(16);
      const key = await deriveAesKey(pwd, salt, PBKDF2_ITERATIONS);
      const fresh = createEmptyHandbook(state.lang);
      const encRecord = await encryptPayload(fresh, key, salt, PBKDF2_ITERATIONS);
      await idbPutVault(encRecord);
      state.hasVault = true;
      state.unlocked = true;
      state.cryptoKey = key;
      state.saltBytes = salt;
      state.iterations = PBKDF2_ITERATIONS;
      state.data = fresh;
      await refreshVoiceIndex();
      state.activeTab = 'emergency';
      renderAppView();
      showToast(t('savedOk'));
    } else {
      const encRecord = await idbGetVault();
      const res = await decryptPayloadWithPassword<Partial<HandbookData>>(encRecord, pwd);
      state.unlocked = true;
      state.cryptoKey = res.key;
      state.saltBytes = res.saltBytes;
      state.iterations = res.iterations;
      state.data = normalizeHandbookData(res.data, state.lang);
      await refreshVoiceIndex();
      state.activeTab = 'dashboard';
      renderAppView();
    }
  } catch {
    errBox.textContent = t('wrongPassword');
    errBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    pwdInput.value = '';
    pwd2Input.value = '';
  }
}

const ALL_TABS: Array<{ id: TabId; labelKey: string; seniorVisible: boolean }> = [
  { id: 'dashboard', labelKey: 'tabDashboard', seniorVisible: true },
  { id: 'emergency', labelKey: 'tabEmergency', seniorVisible: true },
  { id: 'contacts', labelKey: 'tabContacts', seniorVisible: true },
  { id: 'meds', labelKey: 'tabMeds', seniorVisible: true },
  { id: 'voice', labelKey: 'tabVoice', seniorVisible: true },
  { id: 'docs', labelKey: 'tabDocs', seniorVisible: false },
  { id: 'accounts', labelKey: 'tabAccounts', seniorVisible: false },
  { id: 'care', labelKey: 'tabCare', seniorVisible: false },
  { id: 'letters', labelKey: 'tabLetters', seniorVisible: false },
  { id: 'print', labelKey: 'tabPrintShare', seniorVisible: true },
  { id: 'settings', labelKey: 'tabSettings', seniorVisible: true },
];

function renderAppView(): void {
  document.getElementById('view-auth')?.classList.add('hidden');
  document.getElementById('view-app')?.classList.remove('hidden');
  document.getElementById('btn-lock')?.classList.remove('hidden');

  const tabs = state.seniorMode ? ALL_TABS.filter((x) => x.seniorVisible) : ALL_TABS;
  if (!tabs.some((x) => x.id === state.activeTab)) {
    state.activeTab = 'dashboard';
  }

  const tabNav = document.getElementById('main-tabs')!;
  tabNav.innerHTML = tabs
    .map(
      (tab) => `
      <button type="button" role="tab" class="nav-tab" data-tab="${tab.id}"
        aria-selected="${state.activeTab === tab.id ? 'true' : 'false'}">
        ${esc(t(tab.labelKey))}
      </button>
    `
    )
    .join('');

  tabNav.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab as TabId;
      renderAppView();
    });
  });

  const container = document.getElementById('panel-container')!;
  switch (state.activeTab) {
    case 'dashboard': renderDashboard(container); break;
    case 'emergency': renderEmergencyPanel(container); break;
    case 'contacts': renderContactsPanel(container); break;
    case 'meds': renderMedsPanel(container); break;
    case 'voice': renderVoicePanel(container); break;
    case 'docs': renderDocsPanel(container); break;
    case 'accounts': renderAccountsPanel(container); break;
    case 'care': renderCarePanel(container); break;
    case 'letters': renderLettersPanel(container); break;
    case 'print': renderPrintSharePanel(container); break;
    case 'settings': renderSettingsPanel(container); break;
  }
}

function renderDashboard(el: HTMLElement): void {
  const d = state.data!;
  const complete = isEmergencyCardComplete(d);
  const updated = d.meta.updatedAt ? new Date(d.meta.updatedAt).toLocaleString() : '-';
  const allCards: Array<{ tab: TabId; title: string; meta: string; seniorVisible: boolean }> = [
    { tab: 'emergency', title: t('tabEmergency'), meta: d.profile.name || '—', seniorVisible: true },
    { tab: 'contacts', title: t('tabContacts'), meta: `${d.profile.emergencyContacts.length}`, seniorVisible: true },
    { tab: 'meds', title: t('tabMeds'), meta: `${d.profile.allergies.length} / ${d.profile.medications.length}`, seniorVisible: true },
    { tab: 'voice', title: t('tabVoice'), meta: `${voiceCount()} / ${VOICE_SLOTS.length}`, seniorVisible: true },
    { tab: 'docs', title: t('tabDocs'), meta: `${d.ids.length} / ${d.insurance.length}`, seniorVisible: false },
    { tab: 'accounts', title: t('tabAccounts'), meta: `${d.accounts.length}`, seniorVisible: false },
    { tab: 'care', title: t('tabCare'), meta: `${d.care.pets.length} / ${d.care.children.length}`, seniorVisible: false },
    { tab: 'letters', title: t('tabLetters'), meta: `${d.letters.length}`, seniorVisible: false },
    { tab: 'print', title: t('tabPrintShare'), meta: '3 Cards + HTML', seniorVisible: true },
    { tab: 'settings', title: t('tabSettings'), meta: state.seniorMode ? '👴' : 'AES-256-GCM', seniorVisible: true },
  ];
  const cards = state.seniorMode ? allCards.filter((c) => c.seniorVisible) : allCards;

  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h1>${esc(t('tabDashboard'))}</h1>
          <p class="muted" style="margin:0;">${esc(t('lastUpdated'))}: ${esc(updated)}</p>
        </div>
        <span class="badge ${complete ? 'badge-ok' : 'badge-warn'}">
          ${esc(complete ? t('cardStatusComplete') : t('cardStatusIncomplete'))}
        </span>
      </div>
      <div class="grid-3">
        ${cards
          .map(
            (c) => `
          <button type="button" class="module-card" data-goto="${c.tab}">
            <strong>${esc(c.title)}</strong>
            <span class="muted">${esc(c.meta)}</span>
          </button>
        `
          )
          .join('')}
      </div>
    </div>
  `;
  el.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.goto as TabId;
      renderAppView();
    });
  });
}

function renderEmergencyPanel(el: HTMLElement): void {
  const p = state.data!.profile;
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2>${esc(t('tabEmergency'))}</h2>
        <button type="button" class="btn-primary" id="save-emergency">${esc(t('saveBtn'))}</button>
      </div>
      <div class="alert alert-warn">${esc(t('medicalNote'))}</div>
      <div class="grid-3">
        <div class="field">
          <label for="p-name">${esc(t('name'))} *</label>
          <input id="p-name" type="text" value="${esc(p.name)}" />
        </div>
        <div class="field">
          <label for="p-birth">${esc(t('birthDate'))}</label>
          <input id="p-birth" type="date" value="${esc(p.birthDate)}" />
        </div>
        <div class="field">
          <label for="p-blood">${esc(t('bloodType'))}</label>
          <select id="p-blood">
            ${['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', '未知 / Unknown']
              .map((v) => `<option value="${esc(v)}" ${p.bloodType === v ? 'selected' : ''}>${esc(v || '—')}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label for="p-reminder">${esc(t('keyReminder'))} *</label>
        <textarea id="p-reminder">${esc(p.keyReminder)}</textarea>
      </div>
      <label class="checkbox-row">
        <input id="p-show-print" type="checkbox" ${p.showOnPrint !== false ? 'checked' : ''} />
        <span>${esc(t('showOnPrint'))}</span>
      </label>
      <div style="display:flex; flex-wrap:wrap; gap:0.65rem; margin-top:1rem;">
        <button type="button" id="jump-contacts">${esc(t('tabContacts'))} (${p.emergencyContacts.length})</button>
        <button type="button" id="jump-meds">${esc(t('tabMeds'))} (${p.allergies.length + p.medications.length})</button>
        <button type="button" id="jump-voice">${esc(t('tabVoice'))} (${voiceCount()})</button>
        <button type="button" class="btn-accent" id="jump-print">${esc(t('tabPrintShare'))}</button>
      </div>
    </div>
  `;

  const saveFn = async (): Promise<void> => {
    p.name = (document.getElementById('p-name') as HTMLInputElement).value.trim();
    p.birthDate = (document.getElementById('p-birth') as HTMLInputElement).value;
    p.bloodType = (document.getElementById('p-blood') as HTMLSelectElement).value;
    p.keyReminder = (document.getElementById('p-reminder') as HTMLTextAreaElement).value.trim();
    p.showOnPrint = (document.getElementById('p-show-print') as HTMLInputElement).checked;
    await persistCurrentData();
  };

  document.getElementById('save-emergency')?.addEventListener('click', () => void saveFn());
  document.getElementById('jump-contacts')?.addEventListener('click', async () => { await saveFn(); state.activeTab = 'contacts'; renderAppView(); });
  document.getElementById('jump-meds')?.addEventListener('click', async () => { await saveFn(); state.activeTab = 'meds'; renderAppView(); });
  document.getElementById('jump-voice')?.addEventListener('click', async () => { await saveFn(); state.activeTab = 'voice'; renderAppView(); });
  document.getElementById('jump-print')?.addEventListener('click', async () => { await saveFn(); state.activeTab = 'print'; renderAppView(); });
}

interface ListFieldDef {
  key: string;
  label: string;
  type?: 'text' | 'tel' | 'number' | 'checkbox' | 'select' | 'textarea';
  options?: Array<{ value: string; label: string }>;
}

function renderListEditor<T extends Record<string, unknown>>(
  container: HTMLElement,
  config: {
    title: string;
    warning?: string;
    items: T[];
    fields: ListFieldDef[];
    onAdd: () => T;
    onSave: (list: T[], persist: boolean) => Promise<void>;
  }
): void {
  const { title, warning, items, fields, onAdd, onSave } = config;
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2>${esc(title)}</h2>
        <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
          <button type="button" id="list-add-btn">+ ${esc(t('addBtn'))}</button>
          <button type="button" class="btn-primary" id="list-save-btn">${esc(t('saveBtn'))}</button>
        </div>
      </div>
      ${warning ? `<div class="alert alert-warn">${esc(warning)}</div>` : ''}
      <div id="list-items-wrap">
        ${
          items.length === 0
            ? '<p class="muted">—</p>'
            : items
                .map(
                  (item, idx) => `
          <div class="item-box" data-idx="${idx}">
            <div class="item-box-head">
              <strong>#${idx + 1}</strong>
              <button type="button" class="btn-sm btn-danger" data-del="${idx}">${esc(t('removeBtn'))}</button>
            </div>
            <div class="grid-2">
              ${fields
                .map((f) => {
                  const id = `f-${idx}-${f.key}`;
                  if (f.type === 'checkbox') {
                    return `<label class="checkbox-row"><input id="${id}" data-key="${f.key}" type="checkbox" ${item[f.key] ? 'checked' : ''} /><span>${esc(f.label)}</span></label>`;
                  }
                  if (f.type === 'select' && f.options) {
                    return `<div class="field"><label for="${id}">${esc(f.label)}</label><select id="${id}" data-key="${f.key}">
                      ${f.options.map((o) => `<option value="${esc(o.value)}" ${item[f.key] === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
                    </select></div>`;
                  }
                  if (f.type === 'textarea') {
                    return `<div class="field" style="grid-column:1/-1;"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" data-key="${f.key}">${esc(item[f.key])}</textarea></div>`;
                  }
                  return `<div class="field"><label for="${id}">${esc(f.label)}</label><input id="${id}" data-key="${f.key}" type="${f.type || 'text'}" value="${esc(item[f.key])}" /></div>`;
                })
                .join('')}
            </div>
          </div>
        `
                )
                .join('')
        }
      </div>
    </div>
  `;

  function collect(): T[] {
    const boxes = container.querySelectorAll<HTMLElement>('.item-box');
    const next: T[] = [];
    boxes.forEach((box) => {
      const obj: Record<string, unknown> = {};
      fields.forEach((f) => {
        const input = box.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-key="${f.key}"]`);
        if (!input) return;
        if (f.type === 'checkbox') obj[f.key] = (input as HTMLInputElement).checked;
        else if (f.type === 'number') obj[f.key] = Number(input.value) || 1;
        else obj[f.key] = input.value.trim();
      });
      next.push(obj as T);
    });
    return next;
  }

  container.querySelector('#list-add-btn')?.addEventListener('click', () => {
    const cur = collect();
    cur.push(onAdd());
    void onSave(cur, false);
  });
  container.querySelector('#list-save-btn')?.addEventListener('click', () => void onSave(collect(), true));
  container.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cur = collect();
      cur.splice(Number(btn.dataset.del), 1);
      void onSave(cur, false);
    });
  });
}

function renderContactsPanel(el: HTMLElement): void {
  renderListEditor(el, {
    title: t('tabContacts'),
    items: state.data!.profile.emergencyContacts as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'name', label: t('contactName') },
      { key: 'relation', label: t('relation') },
      { key: 'phone', label: t('phone'), type: 'tel' },
      { key: 'priority', label: t('priority'), type: 'number' },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ name: '', relation: '', phone: '', priority: state.data!.profile.emergencyContacts.length + 1, note: '' }),
    onSave: async (list, persist) => {
      state.data!.profile.emergencyContacts = list as unknown as HandbookData['profile']['emergencyContacts'];
      if (persist) await persistCurrentData();
      renderContactsPanel(el);
    },
  });
}

function renderMedsPanel(el: HTMLElement): void {
  el.innerHTML = '<div id="allergies-slot"></div><div id="meds-slot"></div>';
  renderListEditor(el.querySelector('#allergies-slot') as HTMLElement, {
    title: t('allergies'),
    warning: t('medicalNote'),
    items: state.data!.profile.allergies as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'name', label: t('allergyName') },
      { key: 'reaction', label: t('reaction') },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ name: '', reaction: '', note: '' }),
    onSave: async (list, persist) => {
      state.data!.profile.allergies = list as unknown as HandbookData['profile']['allergies'];
      if (persist) await persistCurrentData();
      renderMedsPanel(el);
    },
  });
  renderListEditor(el.querySelector('#meds-slot') as HTMLElement, {
    title: t('medications'),
    items: state.data!.profile.medications as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'name', label: t('medName') },
      { key: 'dose', label: t('dose') },
      { key: 'frequency', label: t('frequency') },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ name: '', dose: '', frequency: '', note: '' }),
    onSave: async (list, persist) => {
      state.data!.profile.medications = list as unknown as HandbookData['profile']['medications'];
      if (persist) await persistCurrentData();
      renderMedsPanel(el);
    },
  });
}

async function startVoiceRecording(slot: VoiceSlotId, panelEl: HTMLElement): Promise<void> {
  if (state.recordingHandle) {
    stopActiveRecording(false);
    return;
  }
  if (!isVoiceRecordingSupported()) {
    showToast(t('voiceUnsupported'));
    return;
  }
  try {
    state.recordingSlot = slot;
    state.recordingElapsedSec = 0;
    state.recordingHandle = await beginLocalVoiceCapture({
      onTick: (elapsed) => {
        state.recordingElapsedSec = elapsed;
        const timerEl = document.getElementById(`rec-timer-${slot}`);
        if (timerEl) timerEl.textContent = `${formatDuration(elapsed)} / 1:00`;
      },
      onComplete: async ({ blob, mimeType, durationSec }) => {
        state.recordingHandle = null;
        state.recordingSlot = null;
        state.recordingElapsedSec = 0;
        if (!state.unlocked || !state.cryptoKey) return;
        const rawBuf = await blob.arrayBuffer();
        const enc = await encryptBinaryWithKey(rawBuf, state.cryptoKey);
        await idbPutVoice({
          slot,
          mimeType,
          durationSec,
          sizeBytes: rawBuf.byteLength,
          recordedAt: new Date().toISOString(),
          iv: enc.iv,
          ciphertext: enc.ciphertext,
        });
        if (state.voiceAudioUrls[slot]) {
          URL.revokeObjectURL(state.voiceAudioUrls[slot]!);
          delete state.voiceAudioUrls[slot];
        }
        await refreshVoiceIndex();
        await persistCurrentData();
        showToast(t('voiceSavedToast'));
        if (state.activeTab === 'voice') renderVoicePanel(panelEl);
      },
      onCancel: () => {
        state.recordingHandle = null;
        state.recordingSlot = null;
        state.recordingElapsedSec = 0;
        if (state.activeTab === 'voice') renderVoicePanel(panelEl);
      },
    });
    renderVoicePanel(panelEl);
  } catch {
    state.recordingSlot = null;
    state.recordingHandle = null;
    showToast(t('voiceMicDenied'));
  }
}

async function playDecryptedVoice(slot: VoiceSlotId, panelEl: HTMLElement): Promise<void> {
  try {
    const rec = await idbGetVoice(slot);
    if (!rec || !state.cryptoKey) return;
    const plainBuf = await decryptBinaryWithKey(rec, state.cryptoKey);
    if (state.voiceAudioUrls[slot]) {
      URL.revokeObjectURL(state.voiceAudioUrls[slot]!);
    }
    const blob = new Blob([plainBuf], { type: rec.mimeType || 'audio/webm' });
    const url = URL.createObjectURL(blob);
    state.voiceAudioUrls[slot] = url;

    const audioSlot = panelEl.querySelector(`#audio-wrap-${slot}`);
    if (audioSlot) {
      audioSlot.innerHTML = '';
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.autoplay = true;
      audio.className = 'voice-audio';
      audio.src = url;
      audioSlot.appendChild(audio);
    }
  } catch {
    showToast(t('wrongPassword'));
  }
}

async function deleteVoiceSlot(slot: VoiceSlotId, panelEl: HTMLElement): Promise<void> {
  if (!window.confirm(t('voiceDeleteConfirm'))) return;
  if (state.voiceAudioUrls[slot]) {
    URL.revokeObjectURL(state.voiceAudioUrls[slot]!);
    delete state.voiceAudioUrls[slot];
  }
  await idbDeleteVoice(slot);
  await refreshVoiceIndex();
  await persistCurrentData();
  showToast(t('voiceDeletedToast'));
  renderVoicePanel(panelEl);
}

function renderVoicePanel(el: HTMLElement): void {
  const supported = isVoiceRecordingSupported();
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2>${esc(t('voiceTitle'))}</h2>
        <span class="badge badge-ok">${voiceCount()} / ${VOICE_SLOTS.length} (${esc(formatBytes(totalVoiceSizeBytes()))})</span>
      </div>
      <div class="alert alert-warn">${esc(t('voicePrivacyWarn'))}</div>
      ${!supported ? `<div class="alert alert-danger">${esc(t('voiceUnsupported'))}</div>` : ''}
      <div>
        ${VOICE_SLOTS.map((slot) => {
          const meta = state.voiceIndex[slot];
          const isRecThis = state.recordingSlot === slot;
          const isRecOther = state.recordingSlot !== null && state.recordingSlot !== slot;
          return `
            <div class="voice-slot-card">
              <div class="item-box-head">
                <div>
                  <strong style="font-size:1.08em;">${esc(t(`voiceSlot_${slot}`))}</strong>
                  <div class="muted">${esc(t(`voiceSlotDesc_${slot}`))}</div>
                </div>
                ${
                  isRecThis
                    ? `<span class="badge badge-rec">● ${esc(t('voiceRecordingNow'))} <span id="rec-timer-${slot}">${formatDuration(state.recordingElapsedSec)} / 1:00</span></span>`
                    : meta
                      ? `<span class="badge badge-ok">${esc(t('voiceRecorded'))} · ${formatDuration(meta.durationSec)} · ${esc(formatBytes(meta.sizeBytes))}</span>`
                      : `<span class="badge badge-warn">${esc(t('voiceEmpty'))}</span>`
                }
              </div>
              <div class="voice-controls">
                ${
                  isRecThis
                    ? `<button type="button" class="btn-danger" data-vstop="${slot}">${esc(t('voiceStopRec'))}</button>`
                    : `<button type="button" class="btn-primary" data-vrec="${slot}" ${!supported || isRecOther ? 'disabled' : ''}>${esc(meta ? t('voiceReRec') : t('voiceStartRec'))}</button>`
                }
                ${
                  meta && !isRecThis
                    ? `
                  <button type="button" class="btn-accent" data-vplay="${slot}">${esc(t('voicePlay'))} (${formatDuration(meta.durationSec)})</button>
                  <button type="button" class="btn-danger" data-vdel="${slot}">${esc(t('voiceDelete'))}</button>
                `
                    : ''
                }
              </div>
              <div id="audio-wrap-${slot}"></div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  el.querySelectorAll<HTMLButtonElement>('[data-vrec]').forEach((btn) => {
    btn.addEventListener('click', () => void startVoiceRecording(btn.dataset.vrec as VoiceSlotId, el));
  });
  el.querySelectorAll<HTMLButtonElement>('[data-vstop]').forEach((btn) => {
    btn.addEventListener('click', () => stopActiveRecording(false));
  });
  el.querySelectorAll<HTMLButtonElement>('[data-vplay]').forEach((btn) => {
    btn.addEventListener('click', () => void playDecryptedVoice(btn.dataset.vplay as VoiceSlotId, el));
  });
  el.querySelectorAll<HTMLButtonElement>('[data-vdel]').forEach((btn) => {
    btn.addEventListener('click', () => void deleteVoiceSlot(btn.dataset.vdel as VoiceSlotId, el));
  });
}

function renderDocsPanel(el: HTMLElement): void {
  el.innerHTML = '<div id="ids-slot"></div><div id="ins-slot"></div>';
  renderListEditor(el.querySelector('#ids-slot') as HTMLElement, {
    title: t('idsSection'),
    items: state.data!.ids as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'type', label: t('docType') },
      { key: 'numberHint', label: t('numberHint') },
      { key: 'location', label: t('location') },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ type: '', numberHint: '', location: '', note: '' }),
    onSave: async (list, persist) => {
      state.data!.ids = list as unknown as HandbookData['ids'];
      if (persist) await persistCurrentData();
      renderDocsPanel(el);
    },
  });
  renderListEditor(el.querySelector('#ins-slot') as HTMLElement, {
    title: t('insuranceSection'),
    items: state.data!.insurance as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'type', label: t('docType') },
      { key: 'provider', label: t('provider') },
      { key: 'numberHint', label: t('numberHint') },
      { key: 'location', label: t('location') },
      { key: 'contact', label: t('contactInfo') },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ type: '', provider: '', numberHint: '', location: '', contact: '', note: '' }),
    onSave: async (list, persist) => {
      state.data!.insurance = list as unknown as HandbookData['insurance'];
      if (persist) await persistCurrentData();
      renderDocsPanel(el);
    },
  });
}

function renderAccountsPanel(el: HTMLElement): void {
  renderListEditor(el, {
    title: t('tabAccounts'),
    warning: t('accountWarning'),
    items: state.data!.accounts as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'service', label: t('serviceName') },
      { key: 'usernameHint', label: t('usernameHint') },
      { key: 'whereToFind', label: t('whereToFind') },
      { key: 'recoveryHint', label: t('recoveryHint') },
      { key: 'familyHandle', label: t('familyHandle'), type: 'checkbox' },
      { key: 'note', label: t('note') },
    ],
    onAdd: () => ({ service: '', usernameHint: '', whereToFind: '', recoveryHint: '', familyHandle: true, note: '' }),
    onSave: async (list, persist) => {
      state.data!.accounts = list as unknown as HandbookData['accounts'];
      if (persist) await persistCurrentData();
      renderAccountsPanel(el);
    },
  });
}

function renderCarePanel(el: HTMLElement): void {
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2>${esc(t('carePreferences'))}</h2>
        <button type="button" class="btn-primary" id="save-care-pref">${esc(t('saveBtn'))}</button>
      </div>
      <div class="alert alert-warn">${esc(t('careWarning'))}</div>
      <div class="field">
        <label for="care-pref-text">${esc(t('carePreferences'))}</label>
        <textarea id="care-pref-text">${esc(state.data!.care.preferences)}</textarea>
      </div>
    </div>
    <div id="pets-slot"></div>
    <div id="kids-slot"></div>
  `;
  document.getElementById('save-care-pref')?.addEventListener('click', async () => {
    state.data!.care.preferences = (document.getElementById('care-pref-text') as HTMLTextAreaElement).value.trim();
    await persistCurrentData();
  });
  renderListEditor(el.querySelector('#pets-slot') as HTMLElement, {
    title: t('petsSection'),
    items: state.data!.care.pets as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'name', label: t('petName') },
      { key: 'feeding', label: t('feeding') },
      { key: 'vet', label: t('vet') },
      { key: 'keyLocation', label: t('keyLocation') },
    ],
    onAdd: () => ({ name: '', feeding: '', vet: '', keyLocation: '' }),
    onSave: async (list, persist) => {
      state.data!.care.pets = list as unknown as HandbookData['care']['pets'];
      if (persist) await persistCurrentData();
      renderCarePanel(el);
    },
  });
  renderListEditor(el.querySelector('#kids-slot') as HTMLElement, {
    title: t('childrenSection'),
    items: state.data!.care.children as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'name', label: t('childName') },
      { key: 'school', label: t('school') },
      { key: 'contact', label: t('contactInfo') },
      { key: 'pickup', label: t('pickup') },
    ],
    onAdd: () => ({ name: '', school: '', contact: '', pickup: '' }),
    onSave: async (list, persist) => {
      state.data!.care.children = list as unknown as HandbookData['care']['children'];
      if (persist) await persistCurrentData();
      renderCarePanel(el);
    },
  });
}

function renderLettersPanel(el: HTMLElement): void {
  renderListEditor(el, {
    title: t('tabLetters'),
    warning: t('lettersWarning'),
    items: state.data!.letters as unknown as Array<Record<string, unknown>>,
    fields: [
      { key: 'title', label: t('letterTitle') },
      {
        key: 'unlockType',
        label: t('unlockType'),
        type: 'select',
        options: [
          { value: 'now', label: t('unlockNow') },
          { value: 'date', label: t('unlockDate') },
          { value: 'event', label: t('unlockEvent') },
        ],
      },
      { key: 'unlockValue', label: t('unlockValue') },
      { key: 'showInReadonly', label: t('showInReadonly'), type: 'checkbox' },
      { key: 'content', label: t('letterContent'), type: 'textarea' },
    ],
    onAdd: () => ({ title: '', content: '', unlockType: 'now', unlockValue: '', showInReadonly: true }),
    onSave: async (list, persist) => {
      state.data!.letters = list as unknown as HandbookData['letters'];
      if (persist) await persistCurrentData();
      renderLettersPanel(el);
    },
  });
}

async function collectDecryptedVoicesForExport(): Promise<EmbeddedVoiceExport[]> {
  if (!state.cryptoKey) return [];
  const records = await idbGetAllVoices();
  const out: EmbeddedVoiceExport[] = [];
  for (const rec of records) {
    const plainBuf = await decryptBinaryWithKey(rec, state.cryptoKey);
    out.push({
      slot: rec.slot,
      mimeType: rec.mimeType,
      durationSec: rec.durationSec,
      sizeBytes: rec.sizeBytes,
      recordedAt: rec.recordedAt,
      audioBase64: bytesToBase64(new Uint8Array(plainBuf)),
    });
  }
  out.sort((a, b) => VOICE_SLOTS.indexOf(a.slot) - VOICE_SLOTS.indexOf(b.slot));
  return out;
}

function renderPrintSharePanel(el: HTMLElement): void {
  const vCount = voiceCount();
  const vBytes = totalVoiceSizeBytes();
  const estBase64Bytes = Math.round(vBytes * 1.38);

  const renderCard = (): string =>
    buildPrintCardHTML(state.data!, {
      mode: state.printMode,
      lang: state.lang,
      includeAccounts: state.printIncludeAccounts,
      includeVoiceNotice: state.printIncludeVoiceNotice,
      readonlyHint: state.printReadonlyHint,
    });

  el.innerHTML = `
    <div class="card">
      <div class="card-header no-print">
        <h2>${esc(t('tabPrintShare'))}</h2>
        <button type="button" class="btn-primary" id="btn-print-now">🖨️ ${esc(t('printNowBtn'))}</button>
      </div>
      <div class="no-print">
        <div style="display:flex; flex-wrap:wrap; gap:0.55rem; margin-bottom:0.85rem;">
          <button type="button" class="${state.printMode === 'wallet' ? 'btn-primary' : ''}" data-pmode="wallet">${esc(t('printWallet'))}</button>
          <button type="button" class="${state.printMode === 'fridge' ? 'btn-primary' : ''}" data-pmode="fridge">${esc(t('printFridge'))}</button>
          <button type="button" class="${state.printMode === 'emergency' ? 'btn-primary' : ''}" data-pmode="emergency">${esc(t('printEmergency'))}</button>
        </div>
        <label class="checkbox-row">
          <input id="print-inc-voice-note" type="checkbox" ${state.printIncludeVoiceNotice ? 'checked' : ''} />
          <span>${esc(t('includeVoiceNoticePrint'))}</span>
        </label>
        ${
          !state.seniorMode
            ? `
          <div class="field">
            <label for="print-ro-hint">${esc(t('readonlyHintLabel'))}</label>
            <input id="print-ro-hint" type="text" placeholder="${esc(t('readonlyHintPlaceholder'))}" value="${esc(state.printReadonlyHint)}" />
          </div>
          <label class="checkbox-row">
            <input id="print-inc-acc" type="checkbox" ${state.printIncludeAccounts ? 'checked' : ''} />
            <span>${esc(t('includeAccountsPrint'))}</span>
          </label>
        `
            : ''
        }
      </div>
      <div class="print-preview-wrap" id="print-sheet-root">${renderCard()}</div>
    </div>

    <div class="card no-print">
      <h2>${esc(t('readonlyExportTitle'))}</h2>
      <p class="muted">${esc(t('readonlyExportDesc'))}</p>
      <div class="grid-2">
        <div class="field">
          <label for="ro-passphrase">${esc(t('readonlyPassphrase'))} *</label>
          <input id="ro-passphrase" type="password" minlength="6" autocomplete="new-password" />
        </div>
        <div class="field">
          <label for="ro-expiry">${esc(t('readonlyExpiry'))}</label>
          <input id="ro-expiry" type="date" />
        </div>
      </div>

      <label class="checkbox-row">
        <input type="checkbox" id="ro-minimal-mode" ${state.roMinimalMode ? 'checked' : ''} />
        <span><strong>${esc(t('readonlyMinimalMode'))}</strong></span>
      </label>

      <label class="checkbox-row">
        <input type="checkbox" id="ro-include-voice" ${state.roIncludeVoice ? 'checked' : ''} ${vCount === 0 ? 'disabled' : ''} />
        <span>${esc(t('readonlyIncludeVoice'))} (${vCount} / ${esc(formatBytes(vBytes))})</span>
      </label>

      <div id="ro-voice-size-warn" class="alert alert-warn ${state.roIncludeVoice && vCount > 0 ? '' : 'hidden'}">
        ${esc(t('readonlyVoiceSizeWarn').replace('{size}', formatBytes(estBase64Bytes)))}
      </div>

      <div id="ro-extra-sections" class="${state.roMinimalMode ? 'hidden' : ''}">
        <p style="font-weight:700; margin:0.6rem 0 0.35rem;">${esc(t('readonlySections'))}</p>
        <div class="grid-3">
          <label class="checkbox-row"><input type="checkbox" id="ro-sec-docs" checked /><span>${esc(t('tabDocs'))}</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ro-sec-care" checked /><span>${esc(t('tabCare'))}</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ro-sec-letters" checked /><span>${esc(t('tabLetters'))}</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ro-sec-accounts" /><span>${esc(t('tabAccounts'))}</span></label>
        </div>
      </div>

      <div style="margin-top:0.9rem;">
        <button type="button" class="btn-accent" id="btn-export-readonly">📦 ${esc(t('exportReadonlyBtn'))}</button>
      </div>
    </div>

    ${
      !state.seniorMode
        ? `
      <div class="card no-print">
        <h2>${esc(t('exportBackupTitle'))}</h2>
        <p class="muted">${esc(t('exportBackupDesc'))}</p>
        <label class="checkbox-row">
          <input type="checkbox" id="backup-include-voice" ${vCount > 0 ? 'checked' : ''} ${vCount === 0 ? 'disabled' : ''} />
          <span>${esc(t('backupIncludeVoice'))} (${vCount} / ${esc(formatBytes(vBytes))})</span>
        </label>
        <div style="display:flex; flex-wrap:wrap; gap:0.65rem; margin-top:0.5rem;">
          <button type="button" class="btn-primary" id="btn-export-backup">💾 ${esc(t('exportBackupBtn'))}</button>
          <button type="button" id="btn-import-backup-dash">📂 ${esc(t('importBackupDashBtn'))}</button>
          <input type="file" id="dash-import-file" accept=".json" class="hidden" />
        </div>
      </div>
    `
        : ''
    }
  `;

  el.querySelectorAll<HTMLButtonElement>('[data-pmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.printMode = btn.dataset.pmode as PrintMode;
      renderPrintSharePanel(el);
    });
  });

  document.getElementById('print-inc-voice-note')?.addEventListener('change', (e) => {
    state.printIncludeVoiceNotice = (e.target as HTMLInputElement).checked;
    document.getElementById('print-sheet-root')!.innerHTML = renderCard();
  });

  document.getElementById('print-ro-hint')?.addEventListener('input', (e) => {
    state.printReadonlyHint = (e.target as HTMLInputElement).value;
    document.getElementById('print-sheet-root')!.innerHTML = renderCard();
  });

  document.getElementById('print-inc-acc')?.addEventListener('change', (e) => {
    state.printIncludeAccounts = (e.target as HTMLInputElement).checked;
    document.getElementById('print-sheet-root')!.innerHTML = renderCard();
  });

  document.getElementById('btn-print-now')?.addEventListener('click', () => window.print());

  document.getElementById('ro-minimal-mode')?.addEventListener('change', (e) => {
    state.roMinimalMode = (e.target as HTMLInputElement).checked;
    document.getElementById('ro-extra-sections')?.classList.toggle('hidden', state.roMinimalMode);
  });

  document.getElementById('ro-include-voice')?.addEventListener('change', (e) => {
    state.roIncludeVoice = (e.target as HTMLInputElement).checked;
    document.getElementById('ro-voice-size-warn')?.classList.toggle('hidden', !(state.roIncludeVoice && vCount > 0));
  });

  document.getElementById('btn-export-backup')?.addEventListener('click', async () => {
    const incVoice = (document.getElementById('backup-include-voice') as HTMLInputElement).checked;
    const backupObj: BackupHandbookData = { ...state.data! };
    if (incVoice && vCount > 0) {
      backupObj.embeddedVoices = await collectDecryptedVoicesForExport();
    }
    const encrypted = await encryptPayload(backupObj, state.cryptoKey!, state.saltBytes!, state.iterations);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`openlifebinder-backup-${stamp}.enc.json`, JSON.stringify(encrypted, null, 2), 'application/json');
    showToast(t('exportBackupBtn'));
  });

  document.getElementById('btn-import-backup-dash')?.addEventListener('click', () => {
    document.getElementById('dash-import-file')?.click();
  });
  document.getElementById('dash-import-file')?.addEventListener('change', (e) => void handleBackupFileImport(e, true));

  document.getElementById('btn-export-readonly')?.addEventListener('click', async () => {
    const passInput = document.getElementById('ro-passphrase') as HTMLInputElement;
    const pass = passInput.value;
    if (!pass || pass.length < 6) {
      showToast(t('pwdTooShort'));
      return;
    }
    const expiry = (document.getElementById('ro-expiry') as HTMLInputElement).value;
    const d = state.data!;
    const minimal = (document.getElementById('ro-minimal-mode') as HTMLInputElement).checked;
    const includeVoice = (document.getElementById('ro-include-voice') as HTMLInputElement).checked && vCount > 0;

    const payload: ReadOnlyPayload = {
      version: 1,
      readonly: true,
      minimalSeniorView: minimal,
      exportedAt: new Date().toISOString(),
      expiryReminder: expiry || '',
      profile: {
        name: d.profile.name,
        birthDate: d.profile.birthDate,
        bloodType: d.profile.bloodType,
        keyReminder: d.profile.keyReminder,
      },
      emergencyContacts: sortedContacts(d),
      allergies: d.profile.allergies,
      medications: d.profile.medications,
    };

    if (includeVoice) {
      payload.voiceNotes = await collectDecryptedVoicesForExport();
    }

    if (!minimal) {
      if ((document.getElementById('ro-sec-docs') as HTMLInputElement).checked) {
        payload.ids = d.ids;
        payload.insurance = d.insurance;
      }
      if ((document.getElementById('ro-sec-care') as HTMLInputElement).checked) payload.care = d.care;
      if ((document.getElementById('ro-sec-accounts') as HTMLInputElement).checked) payload.accounts = d.accounts;
      if ((document.getElementById('ro-sec-letters') as HTMLInputElement).checked) {
        payload.letters = d.letters.filter((l) => l.showInReadonly !== false);
      }
    }

    const roSalt = generateSalt(16);
    const roKey = await deriveAesKey(pass, roSalt, PBKDF2_ITERATIONS);
    const encBundle = await encryptPayload(payload, roKey, roSalt, PBKDF2_ITERATIONS);
    const html = buildReadOnlyStandaloneHtml(encBundle, expiry, minimal);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`openlifebinder-readonly-${stamp}.html`, html, 'text/html;charset=utf-8');
    passInput.value = '';
    showToast(t('exportReadonlyBtn'));
  });
}

function renderSettingsPanel(el: HTMLElement): void {
  el.innerHTML = `
    <div class="card">
      <h2>${esc(t('a11yTitle'))}</h2>
      <div class="alert alert-ok">${esc(t('caregiverNotice'))}</div>
      <label class="checkbox-row">
        <input id="set-senior" type="checkbox" ${state.seniorMode ? 'checked' : ''} />
        <span><strong>${esc(t('seniorModeToggleLabel'))}</strong></span>
      </label>
      ${
        !state.seniorMode
          ? `
        <div style="display:flex; flex-wrap:wrap; gap:0.85rem; margin-top:0.5rem;">
          <label class="checkbox-row"><input id="set-large" type="checkbox" ${state.largeText ? 'checked' : ''} /><span>${esc(t('largeTextBtn'))}</span></label>
          <label class="checkbox-row"><input id="set-hc" type="checkbox" ${state.highContrast ? 'checked' : ''} /><span>${esc(t('highContrastBtn'))}</span></label>
          <label class="checkbox-row"><input id="set-rm" type="checkbox" ${state.reducedMotion ? 'checked' : ''} /><span>${esc(t('reducedMotionBtn'))}</span></label>
        </div>
      `
          : ''
      }
    </div>

    ${
      !state.seniorMode
        ? `
      <div class="card">
        <h2>${esc(t('changePwdTitle'))}</h2>
        <form id="change-pwd-form" style="max-width:520px;">
          <div class="field"><label for="cp-old">${esc(t('oldPwd'))}</label><input id="cp-old" type="password" required /></div>
          <div class="field"><label for="cp-new">${esc(t('newPwd'))}</label><input id="cp-new" type="password" required minlength="6" /></div>
          <div class="field"><label for="cp-new2">${esc(t('confirmNewPwd'))}</label><input id="cp-new2" type="password" required minlength="6" /></div>
          <button type="submit" class="btn-primary">${esc(t('changePwdBtn'))}</button>
        </form>
      </div>

      <div class="card">
        <h2>${esc(t('threatTitle'))}</h2>
        <p style="white-space:pre-line;">${esc(t('threatBody'))}</p>
      </div>

      <div class="card" style="border-color: var(--danger);">
        <h2 style="color: var(--danger);">${esc(t('dangerZoneTitle'))}</h2>
        <p class="muted">${esc(t('dangerZoneDesc'))}</p>
        <button type="button" class="btn-danger" id="btn-wipe-all">${esc(t('dangerZoneTitle'))}</button>
      </div>
    `
        : ''
    }
  `;

  document.getElementById('set-senior')?.addEventListener('change', (e) => {
    state.seniorMode = (e.target as HTMLInputElement).checked;
    savePrefs();
    applyA11y();
    renderAppView();
  });

  if (!state.seniorMode) {
    document.getElementById('set-large')?.addEventListener('change', (e) => {
      state.largeText = (e.target as HTMLInputElement).checked;
      savePrefs();
      applyA11y();
    });
    document.getElementById('set-hc')?.addEventListener('change', (e) => {
      state.highContrast = (e.target as HTMLInputElement).checked;
      savePrefs();
      applyA11y();
    });
    document.getElementById('set-rm')?.addEventListener('change', (e) => {
      state.reducedMotion = (e.target as HTMLInputElement).checked;
      savePrefs();
      applyA11y();
    });

    document.getElementById('change-pwd-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target as HTMLFormElement;
      const oldP = (document.getElementById('cp-old') as HTMLInputElement).value;
      const newP = (document.getElementById('cp-new') as HTMLInputElement).value;
      const newP2 = (document.getElementById('cp-new2') as HTMLInputElement).value;
      if (newP.length < 6) { showToast(t('pwdTooShort')); return; }
      if (newP !== newP2) { showToast(t('pwdMismatch')); return; }
      try {
        const curRecord = await idbGetVault();
        const verified = await decryptPayloadWithPassword(curRecord, oldP);
        const allVoices = await idbGetAllVoices();
        const decryptedVoices: Array<{ meta: (typeof allVoices)[number]; plainBuf: ArrayBuffer }> = [];
        for (const vr of allVoices) {
          const plainBuf = await decryptBinaryWithKey(vr, verified.key);
          decryptedVoices.push({ meta: vr, plainBuf });
        }

        const newSalt = generateSalt(16);
        const newKey = await deriveAesKey(newP, newSalt, PBKDF2_ITERATIONS);

        for (const item of decryptedVoices) {
          const reEnc = await encryptBinaryWithKey(item.plainBuf, newKey);
          await idbPutVoice({
            slot: item.meta.slot,
            mimeType: item.meta.mimeType,
            durationSec: item.meta.durationSec,
            sizeBytes: item.meta.sizeBytes,
            recordedAt: item.meta.recordedAt,
            iv: reEnc.iv,
            ciphertext: reEnc.ciphertext,
          });
        }

        state.cryptoKey = newKey;
        state.saltBytes = newSalt;
        state.iterations = PBKDF2_ITERATIONS;
        await persistCurrentData();
        form.reset();
      } catch {
        showToast(t('wrongPassword'));
      }
    });

    document.getElementById('btn-wipe-all')?.addEventListener('click', async () => {
      if (!window.confirm(t('wipeConfirmText'))) return;
      stopActiveRecording(true);
      revokeAllVoiceUrls();
      await wipeAllLocalData();
      state.hasVault = false;
      state.unlocked = false;
      state.cryptoKey = null;
      state.saltBytes = null;
      state.data = null;
      state.voiceIndex = {};
      state.activeTab = 'dashboard';
      renderAuthView();
      showToast(t('wipedDone'));
    });
  }
}

async function restoreEmbeddedVoices(embeddedVoices: EmbeddedVoiceExport[] | undefined, targetKey: CryptoKey): Promise<void> {
  if (!Array.isArray(embeddedVoices) || !embeddedVoices.length) return;
  for (const v of embeddedVoices) {
    if (!v || !VOICE_SLOTS.includes(v.slot) || !v.audioBase64) continue;
    const rawBytes = base64ToBytes(v.audioBase64);
    const enc = await encryptBinaryWithKey(rawBytes.buffer as ArrayBuffer, targetKey);
    await idbPutVoice({
      slot: v.slot,
      mimeType: v.mimeType || 'audio/webm',
      durationSec: Number(v.durationSec) || 1,
      sizeBytes: rawBytes.byteLength,
      recordedAt: v.recordedAt || new Date().toISOString(),
      iv: enc.iv,
      ciphertext: enc.ciphertext,
    });
  }
}

async function handleBackupFileImport(event: Event, isUnlockedImport: boolean): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as EncryptedEnvelope;
    const promptMsg = state.lang === 'zh-CN'
      ? '请输入该加密备份文件对应的主密码以解密导入：'
      : 'Enter the password used to encrypt this backup file:';
    const pwd = window.prompt(promptMsg);
    if (!pwd) return;
    const res = await decryptPayloadWithPassword<Partial<BackupHandbookData>>(parsed, pwd);
    const embeddedVoices = res.data?.embeddedVoices;
    if (res.data && 'embeddedVoices' in res.data) {
      delete res.data.embeddedVoices;
    }
    const normalized = normalizeHandbookData(res.data, state.lang);

    if (isUnlockedImport && state.unlocked && state.cryptoKey) {
      await restoreEmbeddedVoices(embeddedVoices, state.cryptoKey);
      state.data = normalized;
      await refreshVoiceIndex();
      await persistCurrentData();
      state.activeTab = 'dashboard';
      renderAppView();
    } else {
      await restoreEmbeddedVoices(embeddedVoices, res.key);
      const enc = await encryptPayload(normalized, res.key, res.saltBytes, res.iterations);
      await idbPutVault(enc);
      state.hasVault = true;
      state.unlocked = true;
      state.cryptoKey = res.key;
      state.saltBytes = res.saltBytes;
      state.iterations = res.iterations;
      state.data = normalized;
      await refreshVoiceIndex();
      state.activeTab = 'dashboard';
      renderAppView();
      showToast(t('savedOk'));
    }
  } catch {
    showToast(t('wrongPassword'));
  }
}

export async function startApp(): Promise<void> {
  loadPrefs();

  if (!window.crypto || !window.crypto.subtle) {
    const w = document.getElementById('crypto-warning');
    if (w) {
      w.textContent = t('cryptoUnavailable');
      w.classList.remove('hidden');
    }
  }

  document.getElementById('btn-senior-mode')?.addEventListener('click', () => {
    state.seniorMode = !state.seniorMode;
    savePrefs();
    applyA11y();
    if (state.unlocked) renderAppView();
  });

  document.getElementById('btn-exit-senior')?.addEventListener('click', () => {
    state.seniorMode = false;
    savePrefs();
    applyA11y();
    if (state.unlocked) renderAppView();
  });

  document.getElementById('btn-lang')?.addEventListener('click', () => {
    state.lang = state.lang === 'zh-CN' ? 'en' : 'zh-CN';
    savePrefs();
    applyA11y();
    if (state.unlocked) renderAppView();
    else renderAuthView();
  });

  document.getElementById('btn-large-text')?.addEventListener('click', () => {
    state.largeText = !state.largeText;
    savePrefs();
    applyA11y();
  });

  document.getElementById('btn-high-contrast')?.addEventListener('click', () => {
    state.highContrast = !state.highContrast;
    savePrefs();
    applyA11y();
  });

  document.getElementById('btn-lock')?.addEventListener('click', () => {
    stopActiveRecording(true);
    revokeAllVoiceUrls();
    state.unlocked = false;
    state.cryptoKey = null;
    state.data = null;
    state.voiceIndex = {};
    renderAuthView();
  });

  window.addEventListener('pagehide', () => {
    stopActiveRecording(true);
    revokeAllVoiceUrls();
  });

  document.getElementById('auth-form')?.addEventListener('submit', (e) => void handleAuthSubmit(e as SubmitEvent));
  document.getElementById('btn-import-from-auth')?.addEventListener('click', () => {
    document.getElementById('auth-import-file')?.click();
  });
  document.getElementById('auth-import-file')?.addEventListener('change', (e) => void handleBackupFileImport(e, false));

  document.getElementById('btn-wipe-from-auth')?.addEventListener('click', async () => {
    if (!window.confirm(t('wipeConfirmText'))) return;
    stopActiveRecording(true);
    revokeAllVoiceUrls();
    await wipeAllLocalData();
    state.hasVault = false;
    state.unlocked = false;
    state.cryptoKey = null;
    state.saltBytes = null;
    state.data = null;
    state.voiceIndex = {};
    renderAuthView();
    showToast(t('wipedDone'));
  });

  try {
    const existing = await idbGetVault();
    state.hasVault = Boolean(existing);
  } catch {
    state.hasVault = false;
  }

  applyA11y();
  renderAuthView();
}
