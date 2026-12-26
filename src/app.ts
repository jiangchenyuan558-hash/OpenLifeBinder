import {
  createEmptyHandbook,
  isEmergencyCardComplete,
  normalizeHandbookData,
  sortedContacts,
  type EncryptedEnvelope,
  type HandbookData,
  type PrintMode,
  type ReadOnlyPayload,
  type SupportedLang,
  type TabId,
} from './types';
import {
  PBKDF2_ITERATIONS,
  decryptPayloadWithPassword,
  deriveAesKey,
  encryptPayload,
  generateSalt,
} from './crypto/vaultCrypto';
import { PREF_KEY, idbGetVault, idbPutVault, wipeAllLocalData } from './storage/vaultDb';
import { translate } from './i18n/messages';
import { buildPrintCardHTML } from './print/cards';
import { buildReadOnlyStandaloneHtml } from './export/readonlyHtml';
import { downloadTextFile, esc } from './utils';

interface AppState {
  lang: SupportedLang;
  largeText: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  hasVault: boolean;
  unlocked: boolean;
  cryptoKey: CryptoKey | null;
  saltBytes: Uint8Array | null;
  iterations: number;
  data: HandbookData | null;
  activeTab: TabId;
  printMode: PrintMode;
  printIncludeAccounts: boolean;
  printReadonlyHint: string;
}

const state: AppState = {
  lang: 'zh-CN',
  largeText: false,
  highContrast: false,
  reducedMotion: false,
  hasVault: false,
  unlocked: false,
  cryptoKey: null,
  saltBytes: null,
  iterations: PBKDF2_ITERATIONS,
  data: null,
  activeTab: 'dashboard',
  printMode: 'wallet',
  printIncludeAccounts: false,
  printReadonlyHint: '',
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
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), 3200);
}

function loadPrefs(): void {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AppState>;
      if (p.lang === 'en' || p.lang === 'zh-CN') state.lang = p.lang;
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
  document.documentElement.dataset.largeText = String(state.largeText);
  document.documentElement.dataset.highContrast = String(state.highContrast);
  document.documentElement.dataset.reducedMotion = String(state.reducedMotion);

  const ltBtn = document.getElementById('btn-large-text');
  const hcBtn = document.getElementById('btn-high-contrast');
  if (ltBtn) ltBtn.setAttribute('aria-pressed', String(state.largeText));
  if (hcBtn) hcBtn.setAttribute('aria-pressed', String(state.highContrast));

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (k) el.textContent = t(k);
  });
}

async function persistCurrentData(): Promise<void> {
  if (!state.unlocked || !state.cryptoKey || !state.saltBytes || !state.data) return;
  state.data.meta.updatedAt = new Date().toISOString();
  state.data.meta.language = state.lang;
  const encrypted = await encryptPayload(state.data, state.cryptoKey, state.saltBytes, state.iterations);
  await idbPutVault(encrypted);
  showToast(t('savedOk'));
}

function renderAuthView(): void {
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

const TABS: Array<{ id: TabId; labelKey: string }> = [
  { id: 'dashboard', labelKey: 'tabDashboard' },
  { id: 'emergency', labelKey: 'tabEmergency' },
  { id: 'contacts', labelKey: 'tabContacts' },
  { id: 'meds', labelKey: 'tabMeds' },
  { id: 'docs', labelKey: 'tabDocs' },
  { id: 'accounts', labelKey: 'tabAccounts' },
  { id: 'care', labelKey: 'tabCare' },
  { id: 'letters', labelKey: 'tabLetters' },
  { id: 'print', labelKey: 'tabPrintShare' },
  { id: 'settings', labelKey: 'tabSettings' },
];

function renderAppView(): void {
  document.getElementById('view-auth')?.classList.add('hidden');
  document.getElementById('view-app')?.classList.remove('hidden');
  document.getElementById('btn-lock')?.classList.remove('hidden');

  const tabNav = document.getElementById('main-tabs')!;
  tabNav.innerHTML = TABS.map(
    (tab) => `
      <button type="button" role="tab" class="nav-tab" data-tab="${tab.id}"
        aria-selected="${state.activeTab === tab.id ? 'true' : 'false'}">
        ${esc(t(tab.labelKey))}
      </button>
    `
  ).join('');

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
  const cards: Array<{ tab: TabId; title: string; meta: string }> = [
    { tab: 'emergency', title: t('tabEmergency'), meta: d.profile.name || '—' },
    { tab: 'contacts', title: t('tabContacts'), meta: `${d.profile.emergencyContacts.length}` },
    { tab: 'meds', title: t('tabMeds'), meta: `${d.profile.allergies.length} / ${d.profile.medications.length}` },
    { tab: 'docs', title: t('tabDocs'), meta: `${d.ids.length} / ${d.insurance.length}` },
    { tab: 'accounts', title: t('tabAccounts'), meta: `${d.accounts.length}` },
    { tab: 'care', title: t('tabCare'), meta: `${d.care.pets.length} / ${d.care.children.length}` },
    { tab: 'letters', title: t('tabLetters'), meta: `${d.letters.length}` },
    { tab: 'print', title: t('tabPrintShare'), meta: '3 Cards + HTML' },
    { tab: 'settings', title: t('tabSettings'), meta: 'AES-256-GCM' },
  ];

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
      <div style="display:flex; flex-wrap:wrap; gap:0.6rem; margin-top:1rem;">
        <button type="button" id="jump-contacts">${esc(t('tabContacts'))} (${p.emergencyContacts.length})</button>
        <button type="button" id="jump-meds">${esc(t('tabMeds'))} (${p.allergies.length + p.medications.length})</button>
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
  document.getElementById('jump-contacts')?.addEventListener('click', async () => {
    await saveFn();
    state.activeTab = 'contacts';
    renderAppView();
  });
  document.getElementById('jump-meds')?.addEventListener('click', async () => {
    await saveFn();
    state.activeTab = 'meds';
    renderAppView();
  });
  document.getElementById('jump-print')?.addEventListener('click', async () => {
    await saveFn();
    state.activeTab = 'print';
    renderAppView();
  });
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
        <div style="display:flex; gap:0.5rem;">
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
    onAdd: () => ({
      name: '',
      relation: '',
      phone: '',
      priority: state.data!.profile.emergencyContacts.length + 1,
      note: '',
    }),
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
    onAdd: () => ({
      service: '',
      usernameHint: '',
      whereToFind: '',
      recoveryHint: '',
      familyHandle: true,
      note: '',
    }),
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

function renderPrintSharePanel(el: HTMLElement): void {
  const renderCard = (): string =>
    buildPrintCardHTML(state.data!, {
      mode: state.printMode,
      lang: state.lang,
      includeAccounts: state.printIncludeAccounts,
      readonlyHint: state.printReadonlyHint,
    });

  el.innerHTML = `
    <div class="card">
      <div class="card-header no-print">
        <h2>${esc(t('tabPrintShare'))}</h2>
        <button type="button" class="btn-primary" id="btn-print-now">🖨️ ${esc(t('printNowBtn'))}</button>
      </div>
      <div class="no-print">
        <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.85rem;">
          <button type="button" class="${state.printMode === 'wallet' ? 'btn-primary' : ''}" data-pmode="wallet">${esc(t('printWallet'))}</button>
          <button type="button" class="${state.printMode === 'fridge' ? 'btn-primary' : ''}" data-pmode="fridge">${esc(t('printFridge'))}</button>
          <button type="button" class="${state.printMode === 'emergency' ? 'btn-primary' : ''}" data-pmode="emergency">${esc(t('printEmergency'))}</button>
        </div>
        <div class="field">
          <label for="print-ro-hint">${esc(t('readonlyHintLabel'))}</label>
          <input id="print-ro-hint" type="text" placeholder="${esc(t('readonlyHintPlaceholder'))}" value="${esc(state.printReadonlyHint)}" />
        </div>
        <label class="checkbox-row">
          <input id="print-inc-acc" type="checkbox" ${state.printIncludeAccounts ? 'checked' : ''} />
          <span>${esc(t('includeAccountsPrint'))}</span>
        </label>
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
      <p style="font-weight:600; margin-bottom:0.35rem;">${esc(t('readonlySections'))}</p>
      <div class="grid-3">
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-profile" checked /><span>${esc(t('tabEmergency'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-contacts" checked /><span>${esc(t('tabContacts'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-meds" checked /><span>${esc(t('tabMeds'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-docs" checked /><span>${esc(t('tabDocs'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-care" checked /><span>${esc(t('tabCare'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-letters" checked /><span>${esc(t('tabLetters'))}</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ro-sec-accounts" /><span>${esc(t('tabAccounts'))}</span></label>
      </div>
      <div style="margin-top:0.85rem;">
        <button type="button" class="btn-accent" id="btn-export-readonly">📦 ${esc(t('exportReadonlyBtn'))}</button>
      </div>
    </div>

    <div class="card no-print">
      <h2>${esc(t('exportBackupTitle'))}</h2>
      <p class="muted">${esc(t('exportBackupDesc'))}</p>
      <div style="display:flex; flex-wrap:wrap; gap:0.65rem;">
        <button type="button" class="btn-primary" id="btn-export-backup">💾 ${esc(t('exportBackupBtn'))}</button>
        <button type="button" id="btn-import-backup-dash">📂 ${esc(t('importBackupDashBtn'))}</button>
        <input type="file" id="dash-import-file" accept=".json" class="hidden" />
      </div>
    </div>
  `;

  el.querySelectorAll<HTMLButtonElement>('[data-pmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.printMode = btn.dataset.pmode as PrintMode;
      renderPrintSharePanel(el);
    });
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

  document.getElementById('btn-export-backup')?.addEventListener('click', async () => {
    const encrypted = await encryptPayload(state.data!, state.cryptoKey!, state.saltBytes!, state.iterations);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`family-care-backup-${stamp}.enc.json`, JSON.stringify(encrypted, null, 2), 'application/json');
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
    const payload: ReadOnlyPayload = {
      version: 1,
      readonly: true,
      exportedAt: new Date().toISOString(),
      expiryReminder: expiry || '',
    };
    if ((document.getElementById('ro-sec-profile') as HTMLInputElement).checked) {
      payload.profile = {
        name: d.profile.name,
        birthDate: d.profile.birthDate,
        bloodType: d.profile.bloodType,
        keyReminder: d.profile.keyReminder,
      };
    }
    if ((document.getElementById('ro-sec-contacts') as HTMLInputElement).checked) payload.emergencyContacts = sortedContacts(d);
    if ((document.getElementById('ro-sec-meds') as HTMLInputElement).checked) {
      payload.allergies = d.profile.allergies;
      payload.medications = d.profile.medications;
    }
    if ((document.getElementById('ro-sec-docs') as HTMLInputElement).checked) {
      payload.ids = d.ids;
      payload.insurance = d.insurance;
    }
    if ((document.getElementById('ro-sec-care') as HTMLInputElement).checked) payload.care = d.care;
    if ((document.getElementById('ro-sec-accounts') as HTMLInputElement).checked) payload.accounts = d.accounts;
    if ((document.getElementById('ro-sec-letters') as HTMLInputElement).checked) {
      payload.letters = d.letters.filter((l) => l.showInReadonly !== false);
    }

    const roSalt = generateSalt(16);
    const roKey = await deriveAesKey(pass, roSalt, PBKDF2_ITERATIONS);
    const encBundle = await encryptPayload(payload, roKey, roSalt, PBKDF2_ITERATIONS);
    const html = buildReadOnlyStandaloneHtml(encBundle, expiry);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`family-emergency-readonly-${stamp}.html`, html, 'text/html;charset=utf-8');
    passInput.value = '';
    showToast(t('exportReadonlyBtn'));
  });
}

function renderSettingsPanel(el: HTMLElement): void {
  el.innerHTML = `
    <div class="card">
      <h2>${esc(t('a11yTitle'))}</h2>
      <div style="display:flex; flex-wrap:wrap; gap:0.75rem;">
        <label class="checkbox-row"><input id="set-large" type="checkbox" ${state.largeText ? 'checked' : ''} /><span>${esc(t('largeTextBtn'))}</span></label>
        <label class="checkbox-row"><input id="set-hc" type="checkbox" ${state.highContrast ? 'checked' : ''} /><span>${esc(t('highContrastBtn'))}</span></label>
        <label class="checkbox-row"><input id="set-rm" type="checkbox" ${state.reducedMotion ? 'checked' : ''} /><span>${esc(t('reducedMotionBtn'))}</span></label>
      </div>
    </div>

    <div class="card">
      <h2>${esc(t('changePwdTitle'))}</h2>
      <form id="change-pwd-form" style="max-width:500px;">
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
  `;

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
      await decryptPayloadWithPassword(curRecord, oldP);
      const newSalt = generateSalt(16);
      const newKey = await deriveAesKey(newP, newSalt, PBKDF2_ITERATIONS);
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
    await wipeAllLocalData();
    state.hasVault = false;
    state.unlocked = false;
    state.cryptoKey = null;
    state.saltBytes = null;
    state.data = null;
    state.activeTab = 'dashboard';
    renderAuthView();
    showToast(t('wipedDone'));
  });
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
    const res = await decryptPayloadWithPassword<Partial<HandbookData>>(parsed, pwd);
    const normalized = normalizeHandbookData(res.data, state.lang);

    if (isUnlockedImport && state.unlocked && state.cryptoKey) {
      state.data = normalized;
      await persistCurrentData();
      state.activeTab = 'dashboard';
      renderAppView();
    } else {
      const enc = await encryptPayload(normalized, res.key, res.saltBytes, res.iterations);
      await idbPutVault(enc);
      state.hasVault = true;
      state.unlocked = true;
      state.cryptoKey = res.key;
      state.saltBytes = res.saltBytes;
      state.iterations = res.iterations;
      state.data = normalized;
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
    state.unlocked = false;
    state.cryptoKey = null;
    state.data = null;
    renderAuthView();
  });

  document.getElementById('auth-form')?.addEventListener('submit', (e) => void handleAuthSubmit(e as SubmitEvent));
  document.getElementById('btn-import-from-auth')?.addEventListener('click', () => {
    document.getElementById('auth-import-file')?.click();
  });
  document.getElementById('auth-import-file')?.addEventListener('change', (e) => void handleBackupFileImport(e, false));

  document.getElementById('btn-wipe-from-auth')?.addEventListener('click', async () => {
    if (!window.confirm(t('wipeConfirmText'))) return;
    await wipeAllLocalData();
    state.hasVault = false;
    state.unlocked = false;
    state.cryptoKey = null;
    state.saltBytes = null;
    state.data = null;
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
