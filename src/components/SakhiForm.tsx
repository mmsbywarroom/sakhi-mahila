import { useEffect, useState, useRef } from 'react';
import { authUrl, authHeadersJson, uploadUrl, apiBearerToken } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { buildLocationFromUser, type LocationData } from '../lib/profileHelpers';
import { validateIndianMobile10, validateAadhaar12 } from '../lib/validation';
import { ArrowLeft, Upload, CheckCircle, Search, Lock, Loader2 } from 'lucide-react';

interface SakhiFormProps {
  onBack: () => void;
  onSuccess: () => void;
}

const VOTER_FIELD_LABELS: Record<string, string> = {
  e_first_name: 'First name',
  guardian_relation: 'Relationship',
  e_middle_name: 'Father / Husband (roll)',
  sex: 'Sex',
  age: 'Age',
  vcardid: 'EPIC',
  boothid: 'Booth No.',
  part_no: 'Part no.',
  srno: 'Serial no.',
  e_assemblyname: 'Halka',
  mobile_number: 'Mobile Number',
  dob: 'DOB',
  aadhaar_number: 'Aadhaar Number',
};

const VOTER_EDITABLE_KEYS = [
  'e_first_name',
  'guardian_relation',
  'e_middle_name',
  'sex',
  'age',
  'vcardid',
  'boothid',
  'part_no',
  'srno',
  'e_assemblyname',
  'mobile_number',
  'dob',
  'aadhaar_number',
] as const;

/** After successful EPIC match: shown read-only at top, not repeated in form */
const LOCKED_ROLL_KEYS = [
  'e_first_name',
  'sex',
  'age',
  'vcardid',
  'boothid',
  'part_no',
  'srno',
  'e_assemblyname',
] as const;

/** Fields always edited in the form section below (first name is read-only above when matched) */
const FORM_KEYS_EDIT = ['e_middle_name', 'mobile_number', 'dob', 'aadhaar_number'] as const;

function emptyVoterRecord(): Record<string, string> {
  return Object.fromEntries(VOTER_EDITABLE_KEYS.map((k) => [k, '']));
}

/** Normalize voter roll / free-text DOB to YYYY-MM-DD for `<input type="date" />` */
function normalizeDobForInput(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  return '';
}

function dobFromAgeYears(ageStr: string): string {
  const ageNum = parseInt(String(ageStr).replace(/\D/g, ''), 10);
  if (Number.isNaN(ageNum) || ageNum < 1 || ageNum > 120) return '';
  const y = new Date().getFullYear() - ageNum;
  return `${y}-01-01`;
}

export default function SakhiForm({ onBack, onSuccess }: SakhiFormProps) {
  const { user } = useAuth();
  const [location, setLocation] = useState<LocationData | null>(null);
  const [epicInput, setEpicInput] = useState('');
  const [voterFields, setVoterFields] = useState<Record<string, string>>(emptyVoterRecord);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupMessage, setLookupMessage] = useState('');
  /** true when EPIC lookup returned a voter — roll fields shown read-only above */
  const [lookupMatchedRoll, setLookupMatchedRoll] = useState(false);
  /** User chose entry without EPIC search — Voter ID upload first, then full form */
  const [withoutEpicMode, setWithoutEpicMode] = useState(false);
  const [files, setFiles] = useState({
    aadhaarFront: null as File | null,
    aadhaarBack: null as File | null,
    voterId: null as File | null,
  });
  const [livePhoto, setLivePhoto] = useState<string | null>(null);
  const [livePhotoFile, setLivePhotoFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [ocrPreview, setOcrPreview] = useState<{ label: string; text: string }[]>([]);
  const [ocrRawByLabel, setOcrRawByLabel] = useState<Record<string, { label: string; text: string; raw: unknown }>>({});
  const [preUploadedUrls, setPreUploadedUrls] = useState<{
    aadhaarFront?: string | null;
    aadhaarBack?: string | null;
    voterId?: string | null;
  }>({});
  const [existingSakhiCount, setExistingSakhiCount] = useState(0);
  const [allowMoreThanTarget, setAllowMoreThanTarget] = useState(false);

  const votesInVillage = 1500;
  const votesPerSakhi = 100;
  const targetSakhi = Math.floor(votesInVillage / votesPerSakhi);

  const voterIdHasFile = !!(files.voterId || preUploadedUrls.voterId);
  /** Show voter roll + documents only after EPIC match, or after Voter ID upload in without-EPIC flow */
  const showVoterForm = lookupMatchedRoll || (withoutEpicMode && voterIdHasFile);

  const photoInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!user) return;
    setLocation(buildLocationFromUser(user));
  }, [user]);

  useEffect(() => {
    if (!location) {
      setExistingSakhiCount(0);
      return;
    }
    const loadLocationCount = async () => {
      try {
        const response = await fetch(authUrl('location-submission-count'), {
          method: 'POST',
          headers: authHeadersJson(),
          body: JSON.stringify({
            state: location.state,
            district: location.district,
            assembly: location.assembly,
            halka: location.halka,
            village: location.village,
          }),
        });
        const data = await response.json();
        if (data.success) {
          setExistingSakhiCount(data.count || 0);
        }
      } catch {
        setExistingSakhiCount(0);
      }
    };
    loadLocationCount();
  }, [location]);

  const lookupVoterByEpic = async () => {
    const epicRaw = epicInput;
    const epic = epicRaw.trim();
    if (!epic || !location) {
      if (!location) {
        setLookupMessage('Your profile must have an assembly (AC) assigned.');
      }
      return;
    }
    setLookupLoading(true);
    setLookupMessage('');
    setError('');
    try {
      const response = await fetch(authUrl('lookup-voter'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          epic,
          assembly: location.assembly,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Lookup failed');
      }
      if (!data.voter) {
        setLookupMatchedRoll(false);
        setWithoutEpicMode(false);
        setLookupMessage(
          'No voter record for this EPIC in the list. Use “Without EPIC number” to upload a Voter ID and continue.'
        );
        return;
      }
      const row = data.voter as Record<string, unknown>;
      const next: Record<string, string> = { ...emptyVoterRecord() };
      VOTER_EDITABLE_KEYS.forEach((k) => {
        const v = row[k];
        next[k] = v === null || v === undefined ? '' : String(v);
      });
      if (!next.e_first_name.trim()) {
        next.e_first_name = String(row.full_name ?? row.e_first_name ?? '').trim();
      }
      next.mobile_number = voterFields.mobile_number || next.mobile_number || '';
      next.aadhaar_number = voterFields.aadhaar_number || next.aadhaar_number || '';
      let d = normalizeDobForInput(String(next.dob ?? ''));
      if (!d) d = dobFromAgeYears(String(next.age ?? '')) || '';
      next.dob = d;
      setVoterFields(next);
      setLookupMatchedRoll(true);
      setWithoutEpicMode(false);
      setLookupMessage(
        'Voter found — First name and roll details are shown above (read-only). Edit relationship, Father/Husband name, Mobile, DOB, and Aadhaar below.'
      );
    } catch (e) {
      setLookupMatchedRoll(false);
      setWithoutEpicMode(false);
      setLookupMessage(
        e instanceof Error ? e.message : 'Lookup failed. Try again or use “Without EPIC number”.'
      );
    } finally {
      setLookupLoading(false);
    }
  };

  const updateVoterField = (key: string, value: string) => {
    setVoterFields((prev) => ({ ...prev, [key]: value }));
  };

  const updateAgeWithDob = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 3);
    setVoterFields((prev) => {
      const next: Record<string, string> = { ...prev, age: digits };
      const iso = dobFromAgeYears(digits);
      if (iso) next.dob = iso;
      return next;
    });
  };

  const startWithoutEpic = () => {
    setWithoutEpicMode(true);
    setLookupMatchedRoll(false);
    setVoterFields(emptyVoterRecord());
    setEpicInput('');
    setLookupMessage('');
    setError('');
    setFiles((f) => ({ ...f, voterId: null }));
    setPreUploadedUrls((p) => ({ ...p, voterId: null }));
    setOcrPreview((prev) => prev.filter((x) => x.label !== 'voter_id'));
    setOcrRawByLabel((prev) => {
      const next = { ...prev };
      delete next.voter_id;
      return next;
    });
  };

  const handleFileChange = (field: keyof typeof files, file: File | null) => {
    setFiles({ ...files, [field]: file });
  };

  const uploadFile = async (file: File, path: string): Promise<string | null> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('path', path);
    const response = await fetch(uploadUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiBearerToken()}` },
      body: formData,
    });
    const data = await response.json();
    if (!response.ok || !data?.success || !data?.url) return null;
    return data.url as string;
  };

  const readOCR = async (imageUrl: string, label: string) => {
    const response = await fetch(authUrl('ocr-extract'), {
      method: 'POST',
      headers: authHeadersJson(),
      body: JSON.stringify({
        userId: 'admin',
        password: 'admin@123',
        imageUrl,
        docType: label,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data?.success) {
      throw new Error(data?.message || data?.raw?.error?.message || 'OCR request failed');
    }
    return {
      label,
      text: data?.extractedText || JSON.stringify(data?.raw || {}, null, 2) || 'No text extracted',
      raw: data?.raw || null,
    };
  };

  const extractAadhaarFrontFields = (text: string) => {
    const normalized = text.replace(/\r/g, '');
    const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);

    const aadhaarMatch = normalized.match(/\b\d{4}\s?\d{4}\s?\d{4}\b/);
    const dobMatch = normalized.match(/\b(?:DOB|DoB|Year of Birth)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4}|\d{4})/i)
      || normalized.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);

    let name = '';
    for (const line of lines) {
      if (
        /government of india|भारत सरकार|male|female|year of birth|dob|aadhaar|आधार|vid/i.test(line)
      ) {
        continue;
      }
      if (/[a-zA-Z\u0900-\u097F]/.test(line) && line.length > 2 && line.length < 60) {
        name = line;
        break;
      }
    }

    let guardian = '';
    const guardianLine = lines.find((l) => /(S\/O|D\/O|W\/O|C\/O|पिता|पति|husband|father)/i.test(l));
    if (guardianLine) {
      guardian = guardianLine.replace(/^(S\/O|D\/O|W\/O|C\/O|पिता|पति|husband|father)\s*[:\-]?\s*/i, '').trim();
    }

    return {
      name,
      dob: dobMatch ? dobMatch[1] || dobMatch[0] : '',
      aadhaarNumber: aadhaarMatch ? aadhaarMatch[0].replace(/\s+/g, ' ').trim() : '',
      guardian,
    };
  };

  const extractAadhaarBackAddress = (text: string) => {
    const normalized = text.replace(/\r/g, '');
    const addressStart = normalized.search(/address|पता/i);
    const source = addressStart >= 0 ? normalized.slice(addressStart) : normalized;
    const lines = source.split('\n').map((l) => l.trim()).filter(Boolean);

    const usefulLines = lines.filter(
      (line) =>
        !/^\d{4}\s?\d{4}\s?\d{4}$/.test(line) &&
        !/^VID[:\s]/i.test(line) &&
        !/uidai|help|www\.|government|aadhaar|आधार/i.test(line)
    );

    const addressOnly = usefulLines.filter(
      (line) =>
        /address|पता|s\/o|d\/o|w\/o|house|h\.?no|street|road|lane|village|ward|district|state|pin|po|ps|\d{6}/i.test(line)
    );

    const finalLines = (addressOnly.length > 0 ? addressOnly : usefulLines)
      .filter((line) => !/^address[:\s-]*$/i.test(line))
      .slice(0, 7);

    let address = finalLines.join(', ');
    if (!address) {
      const fallback = normalized
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 3)
        .filter((l) => !/vid|uidai|help@|www\.|government|आधार|aadhaar/i.test(l))
        .filter((l) => /[a-zA-Z\u0900-\u097F]/.test(l))
        .slice(0, 5);
      address = fallback.join(', ');
    }

    return address;
  };

  const extractVoterFields = (text: string) => {
    const normalized = text.replace(/\r/g, '\n');
    const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);
    const fullOneLine = normalized.replace(/\s+/g, ' ');

    const epicMatch = normalized.match(/\b[A-Z]{3}\d{7}\b/i);
    const mobileMatch = normalized.match(/\b[6-9]\d{9}\b/);
    const aadhaarMatch = normalized.match(/\b\d{4}\s?\d{4}\s?\d{4}\b/);
    const dobMatch =
      normalized.match(/\b(?:DOB|Date of Birth|जन्म तिथि)\s*[:\-]?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/i) ||
      normalized.match(/\b(\d{2}[\/.-]\d{2}[\/.-]\d{4})\b/) ||
      normalized.match(/\b(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})\b/);
    const sexMatch =
      normalized.match(/\b(male|female|पुरुष|महिला|स्त्री|M\/F|लिंग)\b/i);

    const pickEnglishName = (raw: string): string => {
      let v = raw.replace(/^[:\s\-|]+/, '').trim();
      const latin = v.match(/[A-Za-z][A-Za-z0-9\s.'-]{0,79}/);
      if (latin) v = latin[0].trim();
      return v.replace(/\s+/g, ' ').trim();
    };

    const isValidPersonName = (s: string): boolean => {
      const t = s.trim();
      if (t.length < 3 || t.length > 80) return false;
      const up = t.toUpperCase();
      const deny = new Set([
        'PIC',
        'EPIC',
        'ID',
        'UID',
        'NAME',
        'CARD',
        'VOTER',
        'INDIA',
        'SEX',
        'AGE',
        'DOB',
        'MALE',
        'FEMALE',
        'ELECTION',
        'COMMISSION',
        'IDENTITY',
        'PHOTO',
        'YEAR',
        'OLD',
      ]);
      if (deny.has(up)) return false;
      if (/^(PIC|EPIC|UID|ID)$/i.test(t)) return false;
      if (!/[A-Za-z]{2,}/.test(t)) return false;
      return true;
    };

    let name = '';
    let guardian = '';
    let relationHint: '' | 'father' | 'husband' = '';

    // --- Same-line (new PVC + many old cards): "ELECTOR'S NAME : RINKPAL KAUR" / HUSBAND'S NAME : ...
    /** Matches ASCII or curly apostrophe between letters (e.g. ELECTOR'S) */
    const electorApost = "(?:'|\u2019)";
    const electorInline =
      fullOneLine.match(
        new RegExp(
          `ELECTOR${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70}?)(?=\\s+(?:FATHER|HUSBAND|SEX|AGE|DATE|ELECTOR|EPIC|ਪਿਤਾ|ਪਤੀ)|$)`,
          'i'
        )
      ) ||
      fullOneLine.match(
        new RegExp(`ELECTOR${electorApost}?S\\s*NAME\\s*[:\\-–—|]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`, 'i')
      );
    if (electorInline) {
      const cand = pickEnglishName(electorInline[1]);
      if (isValidPersonName(cand)) name = cand;
    }

    /** OCR often drops apostrophe/colon — try several shapes for "HUSBAND'S NAME" / "FATHER'S NAME" */
    const tryGuardianInline = (full: string): { g: string; rel: 'father' | 'husband' } | null => {
      const patterns: RegExp[] = [
        // Standard: HUSBAND'S NAME : VALUE
        new RegExp(
          `HUSBAND${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`,
          'i'
        ),
        // No colon — space only after NAME (common OCR)
        new RegExp(
          `HUSBAND${electorApost}?S\\s*NAME\\s+([A-Za-z][A-Za-z0-9\\s.'-]{2,70}?)(?=\\s+(?:FATHER|SEX|AGE|DATE|ELECTOR|EPIC|ਪਿਤਾ|ਪਤੀ)|$)`,
          'i'
        ),
        // Missing apostrophe: "HUSBANDS NAME" or "HUSBAND S NAME"
        /HUSBANDS?\s+NAME\s*[:\s\-–—|.]*\s*([A-Za-z][A-Za-z0-9\s.'-]{2,70}?)(?=\s+(?:FATHER|SEX|AGE|EPIC|ELECTOR)|$)/i,
        /NAME\s+OF\s+HUSBAND\s*[:\s\-–—|.]*\s*([A-Za-z][A-Za-z0-9\s.'-]{2,70})/i,
      ];
      const fatherPatterns: RegExp[] = [
        new RegExp(`FATHER${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`, 'i'),
        new RegExp(
          `FATHER${electorApost}?S\\s*NAME\\s+([A-Za-z][A-Za-z0-9\\s.'-]{2,70}?)(?=\\s+(?:HUSBAND|SEX|AGE|DATE|ELECTOR|EPIC|ਪਿਤਾ|ਪਤੀ)|$)`,
          'i'
        ),
        /FATHERS?\s+NAME\s*[:\s\-–—|.]*\s*([A-Za-z][A-Za-z0-9\s.'-]{2,70}?)(?=\s+(?:HUSBAND|SEX|AGE|EPIC|ELECTOR)|$)/i,
        /NAME\s+OF\s+FATHER\s*[:\s\-–—|.]*\s*([A-Za-z][A-Za-z0-9\s.'-]{2,70})/i,
      ];
      for (const re of patterns) {
        const m = full.match(re);
        if (m) {
          const g = pickEnglishName(m[1]);
          if (isValidPersonName(g)) return { g, rel: 'husband' };
        }
      }
      for (const re of fatherPatterns) {
        const m = full.match(re);
        if (m) {
          const g = pickEnglishName(m[1]);
          if (isValidPersonName(g)) return { g, rel: 'father' };
        }
      }
      return null;
    };

    const husbandInline = fullOneLine.match(
      new RegExp(
        `HUSBAND${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70}?)(?=\\s+(?:FATHER|SEX|AGE|DATE|ELECTOR|EPIC|ਪਿਤਾ|$)|$)`,
        'i'
      )
    );
    const fatherInline = fullOneLine.match(
      new RegExp(
        `FATHER${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70}?)(?=\\s+(?:HUSBAND|SEX|AGE|DATE|ELECTOR|EPIC|ਪਤੀ|$)|$)`,
        'i'
      )
    );

    if (husbandInline) {
      const g = pickEnglishName(husbandInline[1]);
      if (isValidPersonName(g)) {
        guardian = g;
        relationHint = 'husband';
      }
    }
    if (!guardian && fatherInline) {
      const g = pickEnglishName(fatherInline[1]);
      if (isValidPersonName(g)) {
        guardian = g;
        relationHint = 'father';
      }
    }

    // --- Multi-line: label on one line, English name on next line (older laminated cards)
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const next = lines[i + 1] || '';
      const next2 = lines[i + 2] || '';

      const sameLineElector = line.match(
        new RegExp(`ELECTOR${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`, 'i')
      );
      if (sameLineElector && !name) {
        const cand = pickEnglishName(sameLineElector[1]);
        if (isValidPersonName(cand)) name = cand;
      }

      if (
        !name &&
        new RegExp(`ELECTOR${electorApost}?S\\s*NAME|मतदाता|ਚੋਣਕਾਰ|ਵੋਟਰ`, 'i').test(line) &&
        !sameLineElector
      ) {
        for (const candLine of [next, next2]) {
          if (!candLine) continue;
          if (/^(FATHER|HUSBAND|ELECTOR|SEX|AGE|EPIC)/i.test(candLine)) continue;
          const cand = pickEnglishName(candLine);
          if (isValidPersonName(cand)) {
            name = cand;
            break;
          }
        }
      }

      const sameHusband = line.match(
        new RegExp(`HUSBAND${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`, 'i')
      );
      const sameFather = line.match(
        new RegExp(`FATHER${electorApost}?S\\s*NAME\\s*[:\\-–—|.]+\\s*([A-Za-z][A-Za-z0-9\\s.'-]{2,70})`, 'i')
      );
      if (!guardian && sameHusband) {
        const g = pickEnglishName(sameHusband[1]);
        if (isValidPersonName(g)) {
          guardian = g;
          relationHint = 'husband';
        }
      } else if (!guardian && sameFather) {
        const g = pickEnglishName(sameFather[1]);
        if (isValidPersonName(g)) {
          guardian = g;
          relationHint = 'father';
        }
      }

      if (
        !guardian &&
        new RegExp(`HUSBAND${electorApost}?S\\s*NAME|ਪਤੀ|पति`, 'i').test(line) &&
        !sameHusband
      ) {
        for (const candLine of [next, next2]) {
          if (!candLine) continue;
          if (/^(FATHER|ELECTOR|SEX|AGE|EPIC|HUSBAND)/i.test(candLine)) continue;
          const g = pickEnglishName(candLine);
          if (isValidPersonName(g)) {
            guardian = g;
            relationHint = 'husband';
            break;
          }
        }
      }

      if (
        !guardian &&
        new RegExp(`FATHER${electorApost}?S\\s*NAME|पिता|ਪਿਤਾ`, 'i').test(line) &&
        !sameFather &&
        relationHint !== 'husband'
      ) {
        for (const candLine of [next, next2]) {
          if (!candLine) continue;
          if (/^(HUSBAND|ELECTOR|SEX|AGE|EPIC|FATHER)/i.test(candLine)) continue;
          const g = pickEnglishName(candLine);
          if (isValidPersonName(g)) {
            guardian = g;
            relationHint = 'father';
            break;
          }
        }
      }
    }

    if (!guardian) {
      const relaxed = tryGuardianInline(fullOneLine);
      if (relaxed) {
        guardian = relaxed.g;
        relationHint = relaxed.rel;
      }
    }

    // --- Last-resort name: line with 2+ capital words, not a label (avoid "PIC" from watermarks)
    if (!name) {
      for (const line of lines) {
        if (/ELECTION|COMMISSION|IDENTITY|CARD|PHOTO|EPIC|BARCODE|ਭਾਰਤ|ਨਿਰਵਾਚਨ/i.test(line)) continue;
        if (!/[A-Za-z]{3,}/.test(line)) continue;
        const m = line.match(/\b([A-Z][A-Z]+(?:\s+[A-Z][A-Z]+)+)\b/);
        if (m && isValidPersonName(m[1])) {
          name = m[1].trim();
          break;
        }
      }
    }

    let sexOut = '';
    if (sexMatch) {
      const s = sexMatch[0].replace(/^लिंग\s*\/?\s*/i, '').toLowerCase();
      if (s.startsWith('m') || s.includes('पुरुष')) sexOut = 'M';
      else if (s.startsWith('f') || s.includes('महिला') || s.includes('स्त्री')) sexOut = 'F';
      else sexOut = sexMatch[0].slice(0, 1).toUpperCase();
    }

    const guardianClean = guardian
      .replace(/\s+(SEX|AGE|EPIC|ELECTOR|DOB|MALE|FEMALE|YEAR)\s*$/i, '')
      .trim();

    return {
      epicNumber: epicMatch ? epicMatch[0].toUpperCase() : '',
      name,
      guardian: guardianClean,
      sex: sexOut,
      dob: dobMatch ? dobMatch[1] || dobMatch[0] : '',
      mobile: mobileMatch ? mobileMatch[0] : '',
      aadhaarNumber: aadhaarMatch ? aadhaarMatch[0].replace(/\s+/g, ' ').trim() : '',
      relationHint,
    };
  };

  const applyVoterIdOcrToVoterFields = (rawText: string) => {
    const data = extractVoterFields(rawText);
    setVoterFields((prev) => {
      const next = { ...prev };
      if (data.name.trim()) next.e_first_name = data.name.trim();
      if (data.guardian.trim()) next.e_middle_name = data.guardian.trim();
      if (data.epicNumber) next.vcardid = data.epicNumber;
      const dobIso = normalizeDobForInput(data.dob);
      if (dobIso) next.dob = dobIso;
      if (data.sex) next.sex = data.sex;
      if (data.mobile) next.mobile_number = data.mobile.replace(/\D/g, '').slice(0, 10);
      if (data.aadhaarNumber) next.aadhaar_number = data.aadhaarNumber.replace(/\D/g, '').slice(0, 12);
      if (data.relationHint === 'father' || data.relationHint === 'husband') {
        next.guardian_relation = data.relationHint;
      }
      return next;
    });
  };

  const formatPreviewForLabel = (label: string, text: string) => {
    if (label === 'aadhaar_front') {
      const data = extractAadhaarFrontFields(text);
      return [
        `Name: ${data.name || '-'}`,
        `DOB: ${data.dob || '-'}`,
        `Aadhaar Number: ${data.aadhaarNumber || '-'}`,
        `Father/Husband: ${data.guardian || '-'}`,
      ].join('\n');
    }

    if (label === 'aadhaar_back') {
      const address = extractAadhaarBackAddress(text);
      return `Address: ${address || '-'}`;
    }

    if (label === 'voter_id') {
      const data = extractVoterFields(text);
      return [
        `EPIC Number: ${data.epicNumber || '-'}`,
        `Name: ${data.name || '-'}`,
        `Father/Husband: ${data.guardian || '-'}`,
        `Relationship: ${data.relationHint || '-'}`,
        `Sex: ${data.sex || '-'}`,
        `Date of Birth: ${data.dob || '-'}`,
        `Mobile: ${data.mobile || '-'}`,
        `Aadhaar: ${data.aadhaarNumber || '-'}`,
      ].join('\n');
    }

    return text;
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('Unable to read file'));
          return;
        }
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = () => reject(new Error('Unable to read file'));
      reader.readAsDataURL(file);
    });

  const readOCRFromFile = async (file: File, label: string) => {
    const imageBase64 = await fileToBase64(file);
    const response = await fetch(authUrl('ocr-extract'), {
      method: 'POST',
      headers: authHeadersJson(),
      body: JSON.stringify({
        userId: 'admin',
        password: 'admin@123',
        imageUrl: '',
        imageBase64,
        docType: label,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data?.success) {
      throw new Error(data?.message || data?.raw?.error?.message || 'OCR request failed');
    }
    return {
      label,
      text: data?.extractedText || JSON.stringify(data?.raw || {}, null, 2) || 'No text extracted',
      raw: data?.raw || null,
    };
  };

  const runInstantOCRForFile = async (
    field: keyof typeof files,
    file: File | null,
    uploadPath: string,
    label: string
  ) => {
    handleFileChange(field, file);
    if (!file) return;

    setError('');
    setOcrLoading(true);
    try {
      const ocrItem = await readOCRFromFile(file, label);
      if (label === 'voter_id' && withoutEpicMode) {
        applyVoterIdOcrToVoterFields(ocrItem.text);
      }
      const formattedText = formatPreviewForLabel(label, ocrItem.text);
      setOcrRawByLabel((prev) => ({ ...prev, [label]: ocrItem }));
      setOcrPreview((prev) => {
        const filtered = prev.filter((item) => item.label !== label);
        return [...filtered, { label, text: formattedText }];
      });

      const uploadedUrl = await uploadFile(file, uploadPath);
      if (uploadedUrl) {
        setPreUploadedUrls((prev) => ({ ...prev, [field]: uploadedUrl }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR read failed. Please try again.');
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!location) {
      setError('Your account does not have an assembly (AC) assigned. Please contact the administrator.');
      return;
    }
    const mobile = (voterFields.mobile_number || '').replace(/\D/g, '').slice(0, 10);
    const aadhaarDigits = (voterFields.aadhaar_number || '').replace(/\D/g, '').slice(0, 12);
    const sakhiName = (voterFields.e_first_name || '').trim();
    const guardianName = (voterFields.e_middle_name || '').trim();
    const rel = voterFields.guardian_relation;
    if (!sakhiName || !mobile || !guardianName) {
      setError('First name, Father/Husband name, and Mobile number are required.');
      return;
    }
    if (rel !== 'father' && rel !== 'husband') {
      setError('Please select Father or Husband under Relationship.');
      return;
    }

    if (withoutEpicMode && !files.voterId && !preUploadedUrls.voterId) {
      setError('Voter ID upload is required for entries without EPIC search.');
      return;
    }

    const mobileErr = validateIndianMobile10(mobile);
    if (mobileErr) {
      setError(mobileErr);
      return;
    }

    const aadhaarErr = validateAadhaar12(aadhaarDigits);
    if (aadhaarErr) {
      setError(aadhaarErr);
      return;
    }

    if (existingSakhiCount >= targetSakhi && !allowMoreThanTarget) {
      setError(`Target ${targetSakhi} sakhi complete for this village. Click "Add More" to continue.`);
      return;
    }

    setLoading(true);
    setError('');

    try {
      let aadhaarFrontUrl = null;
      let aadhaarBackUrl = null;
      let voterIdUrl = null;
      let livePhotoUrl = null;

      if (preUploadedUrls.aadhaarFront) {
        aadhaarFrontUrl = preUploadedUrls.aadhaarFront;
      } else if (files.aadhaarFront) {
        aadhaarFrontUrl = await uploadFile(files.aadhaarFront, 'aadhaar');
      }
      if (preUploadedUrls.aadhaarBack) {
        aadhaarBackUrl = preUploadedUrls.aadhaarBack;
      } else if (files.aadhaarBack) {
        aadhaarBackUrl = await uploadFile(files.aadhaarBack, 'aadhaar');
      }
      if (preUploadedUrls.voterId) {
        voterIdUrl = preUploadedUrls.voterId;
      } else if (files.voterId) {
        voterIdUrl = await uploadFile(files.voterId, 'voter-id');
      }

      if (livePhotoFile) {
        livePhotoUrl = await uploadFile(livePhotoFile, 'live-photos');
      } else if (livePhoto) {
        const blob = await (await fetch(livePhoto)).blob();
        const file = new File([blob], 'live-photo.jpg', { type: 'image/jpeg' });
        livePhotoUrl = await uploadFile(file, 'live-photos');
      }

      const ocrItems: { label: string; text: string; raw: unknown }[] = [];

      if (ocrRawByLabel.aadhaar_front) {
        ocrItems.push(ocrRawByLabel.aadhaar_front);
      } else if (aadhaarFrontUrl) {
        ocrItems.push(await readOCR(aadhaarFrontUrl, 'aadhaar_front'));
      }

      if (ocrRawByLabel.aadhaar_back) {
        ocrItems.push(ocrRawByLabel.aadhaar_back);
      } else if (aadhaarBackUrl) {
        ocrItems.push(await readOCR(aadhaarBackUrl, 'aadhaar_back'));
      }

      if (ocrRawByLabel.voter_id) {
        ocrItems.push(ocrRawByLabel.voter_id);
      } else if (voterIdUrl) {
        ocrItems.push(await readOCR(voterIdUrl, 'voter_id'));
      }

      if (ocrRawByLabel.live_photo) {
        ocrItems.push(ocrRawByLabel.live_photo);
      } else if (livePhotoUrl) {
        ocrItems.push(await readOCR(livePhotoUrl, 'live_photo'));
      }

      if (VOTER_EDITABLE_KEYS.some((k) => (voterFields[k] || '').trim() !== '')) {
        ocrItems.push({
          label: 'voter_lookup',
          text: JSON.stringify(voterFields),
          raw: null,
        });
      }
      const compactOcrData = ocrItems.map((item) => ({
        label: item.label,
        text: item.text,
      }));

      const response = await fetch(authUrl('create-submission'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: user?.id,
          sakhi_name: sakhiName,
          sakhi_mobile: mobile,
          aadhaar_number: aadhaarDigits,
          father_name: guardianName,
          husband_name: guardianName,
          state: location!.state,
          district: location!.district,
          assembly: location!.assembly,
          halka: location!.halka,
          village: location!.village,
          booth_number: location!.booth_number,
          aadhaar_front_url: aadhaarFrontUrl,
          aadhaar_back_url: aadhaarBackUrl,
          voter_id_url: voterIdUrl,
          live_photo_url: livePhotoUrl,
          ocr_data: compactOcrData,
        }),
      });

      const saveData = await response.json();
      if (!response.ok || !saveData?.success) {
        throw new Error(saveData?.message || 'Submission save failed');
      }

      setSuccess(true);
      setExistingSakhiCount((prev) => prev + 1);
      setTimeout(() => {
        onSuccess();
      }, 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit form. Please try again.');
      setOcrLoading(false);
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-orange-50 to-amber-50 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md text-center">
          <CheckCircle className="h-20 w-20 text-green-600 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Submission Successful!</h2>
          <p className="text-gray-600">Your entry has been recorded successfully.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 to-amber-50">
      <div className="max-w-5xl mx-auto p-4 py-8">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center gap-4 mb-6">
            <button
              onClick={onBack}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <ArrowLeft className="h-6 w-6 text-gray-600" />
            </button>
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Sakhi Registration</h1>
              <p className="text-gray-600">EPIC, voter details, and documents — zone / district / AC from your profile</p>
            </div>
          </div>

          <div className="space-y-6">
            {!location && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 text-sm">
                <p className="font-semibold mb-1">Assembly (AC) not set on your profile</p>
                <p>New entries require an assigned AC. Please contact your administrator.</p>
              </div>
            )}

            {location && (
              <>
                <div className="w-fit max-w-full">
                  <div className="rounded-lg border border-orange-200 bg-orange-50/90 p-3">
                    <p className="text-xs font-semibold text-orange-900 uppercase tracking-wide mb-2">Your area (login profile)</p>
                    <p className="text-sm text-gray-800 flex flex-wrap gap-x-4 gap-y-1">
                      <span><span className="font-semibold">Zone:</span> {location.state}</span>
                      <span><span className="font-semibold">District:</span> {location.district}</span>
                      <span><span className="font-semibold">AC:</span> {location.assembly}</span>
                    </p>
                  </div>
                </div>

                {existingSakhiCount >= targetSakhi && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                    <p className="text-sm text-amber-800 mb-3">
                      Target {targetSakhi} reached for this village/block.
                    </p>
                    <button
                      onClick={() => setAllowMoreThanTarget(true)}
                      className="bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-all"
                    >
                      Add More
                    </button>
                  </div>
                )}

                <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-1.5">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={epicInput}
                      onChange={(e) => setEpicInput(e.target.value)}
                      autoComplete="off"
                      aria-label="EPIC"
                      className="min-w-0 flex-1 px-2 py-1.5 text-sm border border-blue-200 rounded-md bg-white"
                    />
                    <button
                      type="button"
                      onClick={lookupVoterByEpic}
                      disabled={lookupLoading}
                      aria-label="Lookup"
                      className="inline-flex shrink-0 items-center justify-center p-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                    >
                      {lookupLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <Search className="h-4 w-4" aria-hidden />
                      )}
                    </button>
                  </div>
                  {lookupMessage && (
                    <p className={`text-sm mt-2 ${/no voter|failed|error|lookup/i.test(lookupMessage) && !lookupMessage.includes('found') ? 'text-amber-800' : 'text-green-800'}`}>
                      {lookupMessage}
                    </p>
                  )}
                </div>

                {!lookupMatchedRoll && (
                  <div className="flex flex-wrap items-center gap-3 mt-2">
                    <button
                      type="button"
                      onClick={startWithoutEpic}
                      className="text-xs font-medium text-blue-700 underline decoration-blue-400 underline-offset-2 hover:text-blue-900"
                    >
                      Without EPIC number
                    </button>
                  </div>
                )}

                {withoutEpicMode && !voterIdHasFile && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4">
                    <p className="text-sm font-semibold text-amber-950 mb-1">Upload Voter ID first</p>
                    <p className="text-xs text-amber-900/90 mb-3">
                      We read Name, Mobile, Father / Husband, relationship, DOB, EPIC, and Aadhaar where visible. Fill anything OCR misses.
                    </p>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        runInstantOCRForFile('voterId', e.target.files?.[0] || null, 'voter-id', 'voter_id')
                      }
                      className="w-full text-sm file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-amber-100 file:text-amber-900"
                    />
                    {ocrLoading && <p className="text-xs text-amber-800 mt-2">Reading image…</p>}
                  </div>
                )}

                {showVoterForm && (
                  <>
                <div className="grid grid-cols-1 gap-6 items-start">
                  <div className="space-y-4 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
                    <h3 className="text-md font-semibold text-gray-900">Voter roll details</h3>

                    {lookupMatchedRoll && (
                      <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 p-4 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-200/80 text-slate-700">
                            <Lock className="h-4 w-4" aria-hidden />
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-900">Electoral roll (read-only)</p>
                            <p className="text-xs text-slate-600">From voter list — cannot be edited after a match</p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
                          {LOCKED_ROLL_KEYS.map((key) => (
                            <div
                              key={key}
                              className="rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2.5 shadow-sm"
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                {VOTER_FIELD_LABELS[key]}
                              </p>
                              <p className="text-sm font-medium text-slate-900 break-words">
                                {(voterFields[key] || '').trim() || '—'}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-semibold text-gray-700 mb-2">
                        {lookupMatchedRoll
                          ? 'Complete or edit below'
                          : withoutEpicMode
                            ? 'Complete details (OCR may have filled some fields)'
                            : 'Enter all details below'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(lookupMatchedRoll ? FORM_KEYS_EDIT : VOTER_EDITABLE_KEYS)
                          .filter((k) => k !== 'guardian_relation')
                          .map((key) => {
                          if (key === 'age' && !lookupMatchedRoll) {
                            return (
                              <label key={key} className="block text-sm">
                                <span className="text-gray-600 text-xs">{VOTER_FIELD_LABELS.age}</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={voterFields.age || ''}
                                  onChange={(e) => updateAgeWithDob(e.target.value)}
                                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                  placeholder="Age"
                                />
                              </label>
                            );
                          }
                          if (key === 'dob') {
                            return (
                              <label key={key} className="block text-sm">
                                <span className="text-gray-600 text-xs flex items-center gap-1 flex-wrap">
                                  {VOTER_FIELD_LABELS.dob}
                                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
                                    edit
                                  </span>
                                </span>
                                <input
                                  type="date"
                                  value={normalizeDobForInput(voterFields.dob || '') || voterFields.dob || ''}
                                  onChange={(e) => updateVoterField('dob', e.target.value)}
                                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                />
                              </label>
                            );
                          }
                          if (key === 'mobile_number') {
                            return (
                              <label key={key} className="block text-sm">
                                <span className="text-gray-600 text-xs flex items-center gap-1 flex-wrap">
                                  {VOTER_FIELD_LABELS.mobile_number}
                                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
                                    edit
                                  </span>
                                </span>
                                <div className="mt-1 flex rounded-lg border border-gray-300 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-orange-500 focus-within:border-orange-400">
                                  <span className="shrink-0 px-3 py-2 bg-gray-100 text-gray-700 text-sm border-r border-gray-300 select-none">
                                    +91
                                  </span>
                                  <input
                                    type="tel"
                                    inputMode="numeric"
                                    autoComplete="tel-national"
                                    value={voterFields.mobile_number || ''}
                                    onChange={(e) =>
                                      updateVoterField('mobile_number', e.target.value.replace(/\D/g, '').slice(0, 10))
                                    }
                                    className="min-w-0 flex-1 px-3 py-2 border-0 bg-white text-sm focus:ring-0"
                                    placeholder="9876543210"
                                    maxLength={10}
                                    aria-label="Mobile number 10 digits"
                                  />
                                </div>
                              </label>
                            );
                          }
                          if (key === 'aadhaar_number') {
                            return (
                              <label key={key} className="block text-sm">
                                <span className="text-gray-600 text-xs">{VOTER_FIELD_LABELS.aadhaar_number}</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={voterFields.aadhaar_number || ''}
                                  onChange={(e) =>
                                    updateVoterField('aadhaar_number', e.target.value.replace(/\D/g, '').slice(0, 12))
                                  }
                                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                  placeholder="12 digit Aadhaar number"
                                  maxLength={12}
                                />
                              </label>
                            );
                          }
                          if (key === 'e_middle_name') {
                            return (
                              <div key="e_middle_name_block" className="sm:col-span-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <label className="block text-sm">
                                    <span className="text-gray-600 text-xs">{VOTER_FIELD_LABELS.e_middle_name}</span>
                                    <input
                                      type="text"
                                      value={voterFields.e_middle_name || ''}
                                      onChange={(e) => updateVoterField('e_middle_name', e.target.value)}
                                      className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                    />
                                  </label>
                                  <label className="block text-sm">
                                    <span className="text-gray-600 text-xs">{VOTER_FIELD_LABELS.guardian_relation}</span>
                                    <select
                                      value={voterFields.guardian_relation || ''}
                                      onChange={(e) => updateVoterField('guardian_relation', e.target.value)}
                                      className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                    >
                                      <option value="">Select…</option>
                                      <option value="father">Father</option>
                                      <option value="husband">Husband</option>
                                    </select>
                                  </label>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <label key={key} className="block text-sm">
                              <span className="text-gray-600 text-xs">{VOTER_FIELD_LABELS[key] ?? key}</span>
                              <input
                                type="text"
                                value={voterFields[key] || ''}
                                onChange={(e) => updateVoterField(key, e.target.value)}
                                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                                placeholder={key === 'e_first_name' ? 'First name' : ''}
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

            <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
              <h3 className="text-lg font-semibold text-gray-900">Documents and Photo</h3>
              <div className="rounded-xl border-2 border-dashed border-orange-200 bg-orange-50/40 p-4 md:p-5">
                <p className="text-sm font-semibold text-gray-900 mb-1">Aadhaar (Front &amp; Back)</p>
                <p className="text-xs text-gray-600 mb-4">Upload front and back in the two areas below.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-orange-200 bg-white p-3">
                    <label className="block text-sm font-medium text-orange-900 mb-2">Front</label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => runInstantOCRForFile('aadhaarFront', e.target.files?.[0] || null, 'aadhaar', 'aadhaar_front')}
                      className="w-full text-sm file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-orange-100 file:text-orange-900"
                    />
                    {files.aadhaarFront && (
                      <p className="text-xs text-gray-600 mt-2 truncate" title={files.aadhaarFront.name}>
                        {files.aadhaarFront.name}
                      </p>
                    )}
                  </div>
                  <div className="rounded-lg border border-orange-200 bg-white p-3">
                    <label className="block text-sm font-medium text-orange-900 mb-2">Back</label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => runInstantOCRForFile('aadhaarBack', e.target.files?.[0] || null, 'aadhaar', 'aadhaar_back')}
                      className="w-full text-sm file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-orange-100 file:text-orange-900"
                    />
                    {files.aadhaarBack && (
                      <p className="text-xs text-gray-600 mt-2 truncate" title={files.aadhaarBack.name}>
                        {files.aadhaarBack.name}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Voter ID
                  {withoutEpicMode ? (
                    <span className="ml-1 text-red-600 font-semibold">*</span>
                  ) : null}
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => runInstantOCRForFile('voterId', e.target.files?.[0] || null, 'voter-id', 'voter_id')}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent transition-all"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Upload Photo</label>
                <div className="relative">
                  <Upload className="absolute left-3 top-3.5 h-5 w-5 text-gray-400" />
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setLivePhotoFile(file);
                      setLivePhoto(file ? URL.createObjectURL(file) : null);
                    }}
                    className="w-full pl-12 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent transition-all"
                  />
                </div>
              </div>

              {livePhoto && (
                <div className="space-y-2">
                  <img src={livePhoto} alt="Uploaded" className="w-full max-h-64 object-contain rounded-lg border border-gray-200" />
                  <button
                    type="button"
                    onClick={() => {
                      setLivePhoto(null);
                      setLivePhotoFile(null);
                      if (photoInputRef.current) photoInputRef.current.value = '';
                    }}
                    className="w-full bg-gray-600 hover:bg-gray-700 text-white font-semibold py-2.5 rounded-lg transition-all"
                  >
                    Remove Photo
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="bg-red-50 text-red-600 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            {(ocrLoading || ocrPreview.length > 0) && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-blue-900 mb-2">OCR Preview</h4>
                {ocrLoading && <p className="text-sm text-blue-700">Reading uploaded documents...</p>}
                {!ocrLoading && ocrPreview.length > 0 && (
                  <div className="space-y-3">
                    {ocrPreview.map((item) => (
                      <div key={item.label} className="bg-white rounded border border-blue-100 p-3">
                        <p className="text-xs font-semibold text-gray-600 uppercase mb-1">{item.label}</p>
                        <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{item.text || 'No text extracted'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              onClick={handleSubmit}
              disabled={loading}
              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-semibold py-3 rounded-lg transition-all transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
            >
              {loading ? 'Submitting...' : 'Submit'}
            </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
