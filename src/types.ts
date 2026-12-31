export type SupportedLang = 'zh-CN' | 'en';
export type PrintMode = 'wallet' | 'fridge' | 'emergency';
export type TabId =
  | 'dashboard'
  | 'emergency'
  | 'contacts'
  | 'meds'
  | 'voice'
  | 'docs'
  | 'accounts'
  | 'care'
  | 'letters'
  | 'print'
  | 'settings';

export type VoiceSlotId =
  | 'emergencyNote'
  | 'medicationGuide'
  | 'itemLocations'
  | 'messageToFamily'
  | 'petsAndChildren';

export const VOICE_SLOTS: readonly VoiceSlotId[] = [
  'emergencyNote',
  'medicationGuide',
  'itemLocations',
  'messageToFamily',
  'petsAndChildren',
] as const;

export const MAX_VOICE_SECONDS = 60;

export interface AllergyItem {
  name: string;
  reaction: string;
  note: string;
}

export interface MedicationItem {
  name: string;
  dose: string;
  frequency: string;
  note: string;
}

export interface EmergencyContactItem {
  name: string;
  relation: string;
  phone: string;
  priority: number;
  note: string;
}

export interface InsuranceItem {
  type: string;
  provider: string;
  numberHint: string;
  location: string;
  contact: string;
  note: string;
}

export interface IdDocumentItem {
  type: string;
  numberHint: string;
  location: string;
  note: string;
}

export interface AccountHintItem {
  service: string;
  usernameHint: string;
  whereToFind: string;
  recoveryHint: string;
  familyHandle?: boolean;
  note: string;
}

export interface PetItem {
  name: string;
  feeding: string;
  vet: string;
  keyLocation: string;
}

export interface ChildItem {
  name: string;
  school: string;
  contact: string;
  pickup: string;
}

export interface LetterItem {
  title: string;
  content: string;
  unlockType: 'now' | 'date' | 'event';
  unlockValue: string;
  showInReadonly: boolean;
}

export interface VoiceMetaItem {
  slot: VoiceSlotId;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  recordedAt: string;
}

export interface EncryptedVoiceRecord extends VoiceMetaItem {
  iv: string;
  ciphertext: Uint8Array;
}

export interface EmbeddedVoiceExport extends VoiceMetaItem {
  audioBase64: string;
}

export interface HandbookData {
  version: 1;
  profile: {
    name: string;
    birthDate: string;
    bloodType: string;
    showOnPrint?: boolean;
    allergies: AllergyItem[];
    medications: MedicationItem[];
    emergencyContacts: EmergencyContactItem[];
    keyReminder: string;
  };
  insurance: InsuranceItem[];
  ids: IdDocumentItem[];
  accounts: AccountHintItem[];
  care: {
    preferences: string;
    pets: PetItem[];
    children: ChildItem[];
  };
  letters: LetterItem[];
  voiceMeta: VoiceMetaItem[];
  meta: {
    createdAt: string;
    updatedAt: string;
    language: SupportedLang;
  };
}

export interface BackupHandbookData extends HandbookData {
  embeddedVoices?: EmbeddedVoiceExport[];
}

export interface EncryptedEnvelope {
  format: 'openlifebinder-encrypted' | 'family-care-handbook-encrypted';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  savedAt: string;
}

export interface ReadOnlyPayload {
  version: 1;
  readonly: true;
  minimalSeniorView: boolean;
  exportedAt: string;
  expiryReminder: string;
  profile: {
    name: string;
    birthDate: string;
    bloodType: string;
    keyReminder: string;
  };
  emergencyContacts: EmergencyContactItem[];
  allergies: AllergyItem[];
  medications: MedicationItem[];
  voiceNotes?: EmbeddedVoiceExport[];
  ids?: IdDocumentItem[];
  insurance?: InsuranceItem[];
  care?: HandbookData['care'];
  accounts?: AccountHintItem[];
  letters?: LetterItem[];
}

export function createEmptyHandbook(lang: SupportedLang = 'zh-CN'): HandbookData {
  const now = new Date().toISOString();
  return {
    version: 1,
    profile: {
      name: '',
      birthDate: '',
      bloodType: '',
      showOnPrint: true,
      allergies: [],
      medications: [],
      emergencyContacts: [],
      keyReminder: '',
    },
    insurance: [],
    ids: [],
    accounts: [],
    care: {
      preferences: '',
      pets: [],
      children: [],
    },
    letters: [],
    voiceMeta: [],
    meta: {
      createdAt: now,
      updatedAt: now,
      language: lang,
    },
  };
}

export function normalizeHandbookData(raw: Partial<HandbookData> | null | undefined, lang: SupportedLang): HandbookData {
  const base = createEmptyHandbook(lang);
  return {
    ...base,
    ...(raw || {}),
    version: 1,
    profile: {
      ...base.profile,
      ...((raw && raw.profile) || {}),
      allergies: Array.isArray(raw?.profile?.allergies) ? raw.profile.allergies : [],
      medications: Array.isArray(raw?.profile?.medications) ? raw.profile.medications : [],
      emergencyContacts: Array.isArray(raw?.profile?.emergencyContacts) ? raw.profile.emergencyContacts : [],
    },
    insurance: Array.isArray(raw?.insurance) ? raw.insurance : [],
    ids: Array.isArray(raw?.ids) ? raw.ids : [],
    accounts: Array.isArray(raw?.accounts) ? raw.accounts : [],
    care: {
      ...base.care,
      ...((raw && raw.care) || {}),
      pets: Array.isArray(raw?.care?.pets) ? raw.care.pets : [],
      children: Array.isArray(raw?.care?.children) ? raw.care.children : [],
    },
    letters: Array.isArray(raw?.letters) ? raw.letters : [],
    voiceMeta: Array.isArray(raw?.voiceMeta) ? raw.voiceMeta : [],
    meta: {
      ...base.meta,
      ...((raw && raw.meta) || {}),
    },
  };
}

export function isEmergencyCardComplete(d: HandbookData | null): boolean {
  if (!d || !d.profile) return false;
  const hasName = Boolean(d.profile.name && d.profile.name.trim());
  const hasContact = d.profile.emergencyContacts.some(
    (c) => Boolean(c.name && c.name.trim() && c.phone && c.phone.trim())
  );
  const hasReminder = Boolean(d.profile.keyReminder && d.profile.keyReminder.trim());
  return hasName && hasContact && hasReminder;
}

export function sortedContacts(d: HandbookData): EmergencyContactItem[] {
  return [...d.profile.emergencyContacts].sort(
    (a, b) => (Number(a.priority) || 99) - (Number(b.priority) || 99)
  );
}
