/**
 * Arabic for the clinic's own vocabulary.
 *
 * The API stores one language of content (English, from the demo seed). Rather than
 * change the schema, the app keeps a dictionary of the clinical vocabulary it knows and
 * renders it in the reader's language: specialties, conditions, allergies, diagnoses,
 * the seeded clinical notes, branches and addresses, people's names and units. Anything
 * not in the dictionary is left exactly as the API returned it, so an unknown value is
 * never silently mangled.
 *
 * Drug and test names (Amoxicillin, HbA1c, Hemoglobin (CBC)) are deliberately not
 * translated: they are scientific names, not English words.
 */
import { useI18n, type Locale } from './i18n';

type Table = Record<string, string>;

const SPECIALTIES: Table = {
  Cardiology: 'القلب',
  Dermatology: 'الجلدية',
  Pediatrics: 'الأطفال',
  'Internal Medicine': 'الباطنة',
  'Family Medicine': 'طب الأسرة',
  Orthopedics: 'العظام',
  ENT: 'الأنف والأذن',
};

const CONDITIONS: Table = {
  Hypertension: 'ارتفاع ضغط الدم',
  'Type 2 diabetes': 'السكري من النوع الثاني',
  'Type 1 diabetes': 'السكري من النوع الأول',
  Asthma: 'الربو',
  'Chronic kidney disease': 'مرض الكلى المزمن',
  'Essential hypertension': 'ارتفاع ضغط الدم الأساسي',
  Anemia: 'الأنيميا',
};

const ALLERGIES: Table = {
  Penicillin: 'البنسلين',
  Aspirin: 'الأسبرين',
  Sulfa: 'السلفا',
  Peanuts: 'الفول السوداني',
  Latex: 'اللاتكس',
};

const DIAGNOSES: Table = {
  'Seasonal allergy': 'حساسية موسمية',
  'Hypertension follow-up': 'متابعة ارتفاع ضغط الدم',
  'Acute bronchitis': 'التهاب شعبي حاد',
  'Contact dermatitis': 'التهاب جلد تلامسي',
  'Lower back strain': 'شد أسفل الظهر',
  'Otitis media': 'التهاب الأذن الوسطى',
  'Type 2 diabetes': 'السكري من النوع الثاني',
  'Essential hypertension': 'ارتفاع ضغط الدم الأساسي',
  'Acute pharyngitis': 'التهاب بلعوم حاد',
  Gastroenteritis: 'نزلة معوية',
  Migraine: 'الصداع النصفي',
  'Urinary tract infection': 'التهاب المسالك البولية',
};

const REASONS: Table = {
  'Check-up': 'فحص دوري',
  'Annual check-up': 'فحص سنوي',
  'Follow-up': 'متابعة',
  'Persistent cough': 'كحة مستمرة',
  'Back pain': 'ألم في الظهر',
  'Skin rash': 'طفح جلدي',
  'New symptom': 'عرض جديد',
  'Lab review': 'مراجعة تحاليل',
};

const NOTES: Table = {
  'Symptoms consistent with seasonal allergic rhinitis. Started antihistamine, advised to avoid outdoor exposure on high-pollen days.':
    'الأعراض متوافقة مع حساسية الأنف الموسمية. بدأ مضاد الهيستامين، ونُصح بتجنب الخروج في أيام ارتفاع حبوب اللقاح.',
  'Reports sneezing and itchy eyes each spring. Nasal spray added, review after the season.':
    'يشكو من العطس وحكة العين كل ربيع. أُضيف بخاخ الأنف، والمراجعة بعد انتهاء الموسم.',
  'Home readings averaging 138/86. Dose unchanged, salt intake discussed, review in three months with a lab panel.':
    'متوسط قياسات المنزل 138/86. الجرعة كما هي، ونوقش تقليل الملح، والمراجعة بعد ثلاثة أشهر مع تحاليل.',
  'Blood pressure improved since the last visit. Continue the current dose and keep a home log.':
    'ضغط الدم تحسن منذ الزيارة السابقة. الاستمرار على الجرعة الحالية مع تسجيل القياسات في المنزل.',
  'Chest clear on auscultation, no signs of consolidation. Symptomatic treatment, return if fever persists beyond three days.':
    'الصدر سليم بالتسمع، ولا علامات لالتهاب رئوي. علاج للأعراض، والعودة إذا استمرت الحرارة أكثر من ثلاثة أيام.',
  'Productive cough for six days, afebrile. Antibiotic started, advised fluids and rest, review in one week.':
    'كحة بلغم لمدة ستة أيام بدون حرارة. بدأ مضاد حيوي مع سوائل وراحة، والمراجعة بعد أسبوع.',
  'Localised rash on the forearms after a new detergent. Topical steroid started, trigger avoided.':
    'طفح موضعي في الساعدين بعد استخدام منظف جديد. بدأ كريم كورتيزون موضعي مع تجنب السبب.',
  'Itchy patches improving with the cream. Continue for another week, then stop.':
    'الحكة تتحسن بالكريم. يُستمر أسبوعاً آخر ثم يتوقف.',
  'Mechanical lower back pain after lifting, no red flags on examination. Physiotherapy referral given, avoid heavy lifting for two weeks.':
    'ألم ميكانيكي أسفل الظهر بعد رفع ثقل، ولا علامات خطورة بالفحص. تم تحويله لعلاج طبيعي مع تجنب رفع الأثقال أسبوعين.',
  'Pain easing with stretching. Core strengthening exercises demonstrated, review if it returns.':
    'الألم يخف مع التمدد. تم شرح تمارين تقوية عضلات الجذع، والمراجعة عند تكرار الألم.',
  'Right tympanic membrane inflamed. Antibiotic course started, review if pain or fever worsens.':
    'التهاب في طبلة الأذن اليمنى. بدأ كورس مضاد حيوي، والمراجعة إذا زاد الألم أو الحرارة.',
  'Ear pain settling after two days of treatment. Course to be completed in full.':
    'ألم الأذن يتحسن بعد يومين من العلاج. يُستكمل الكورس كاملاً.',
  'First review of blood pressure and HbA1c. Targets discussed, lifestyle changes agreed, repeat panel in five months.':
    'أول مراجعة لضغط الدم والسكر التراكمي. نوقشت الأهداف واتُّفق على تغييرات نمط الحياة، وإعادة التحاليل بعد خمسة أشهر.',
  'HbA1c trending down on the current dose. No hypoglycaemic episodes reported, next panel in ten months.':
    'السكر التراكمي في انخفاض مع الجرعة الحالية. لا نوبات هبوط سكر، والتحاليل القادمة بعد عشرة أشهر.',
  'Advised rest and hydration. Review in two weeks if symptoms persist.':
    'نُصح بالراحة والسوائل، والمراجعة بعد أسبوعين إذا استمرت الأعراض.',
};

const PLACES: Table = {
  'Nasr City': 'مدينة نصر',
  Maadi: 'المعادي',
  '12 Abbas El Akkad St., Nasr City, Cairo': '12 شارع عباس العقاد، مدينة نصر، القاهرة',
  '9 Road 9, Maadi, Cairo': '9 شارع 9، المعادي، القاهرة',
  Cairo: 'القاهرة',
};

const PEOPLE: Table = {
  'Clinic Admin': 'مدير العيادة',
  'Front Desk': 'مكتب الاستقبال',
  'Lab Desk': 'مكتب المعمل',

  'Sara Hassan': 'سارة حسن',
  'Laila Ibrahim': 'ليلى إبراهيم',
  'Youssef Mahmoud': 'يوسف محمود',
  'Karim Adel': 'كريم عادل',
  'Omar Samir': 'عمر سمير',
  'Mona Nabil': 'منى نبيل',
  'Ahmed Kamal': 'أحمد كمال',
  'Sara Saad': 'سارة سعد',
  'Youssef Farouk': 'يوسف فاروق',
  'Laila Hassan': 'ليلى حسن',
  'Karim Mahmoud': 'كريم محمود',
  'Nour Ibrahim': 'نور إبراهيم',
  'Hassan Adel': 'حسن عادل',
  'Salma Fathy': 'سلمى فتحي',
  'Mostafa Samir': 'مصطفى سمير',
  'Hana Nabil': 'هناء نبيل',
  'Sara Samir': 'سارة سمير',
};

const ORGANISATIONS: Table = {
  'Misr Insurance': 'مصر للتأمين',
  'Nile Health': 'النيل للرعاية الصحية',
  'MedRecords Clinic': 'عيادات ميد ريكوردز',
};

const RELATIONS: Table = {
  Brother: 'الأخ',
  Sister: 'الأخت',
  Mother: 'الأم',
  Father: 'الأب',
  Spouse: 'الزوج/الزوجة',
  Son: 'الابن',
  Daughter: 'الابنة',
  Uncle: 'العم',
  Aunt: 'العمة',
};

/** What the medicine is, and how the pack is counted: both come from the API as English enums. */
const DRUG_FORMS: Table = {
  'Film-coated tablet': 'أقراص مغلفة',
  'Film-coated tablets': 'أقراص مغلفة',
  Capsule: 'كبسولة',
  Capsules: 'كبسولات',
  capsules: 'كبسولات',
  Tablet: 'قرص',
  Tablets: 'أقراص',
  tablets: 'أقراص',
  Cream: 'كريم',
  Ointment: 'مرهم',
  Syrup: 'شراب',
  Suspension: 'معلّق',
  Drops: 'قطرة',
  Inhaler: 'بخّاخة',
  Suppository: 'لبوس',
  Injection: 'حقنة',
  strip: 'شريط',
  blister: 'نفطة',
  tube: 'أنبوبة',
  bottle: 'زجاجة',
  sachet: 'كيس',
};

const UNITS: Table = {
  mmHg: 'ملم زئبق',
  bpm: 'نبضة/دقيقة',
  kg: 'كجم',
  cm: 'سم',
  'mg/dL': 'مجم/دل',
  'g/dL': 'جم/دل',
  '/min': '/دقيقة',
  '°C': '°م',
};


const BIOS: Table = {
  'Consultant in cardiology with 8 years of experience.':
    'استشاري قلب خبرة 8 سنوات.',
  'Consultant in dermatology with 9 years of experience.':
    'استشاري جلدية خبرة 9 سنوات.',
  'Consultant in pediatrics with 10 years of experience.':
    'استشاري طب أطفال خبرة 10 سنوات.',
  'Consultant in internal medicine with 11 years of experience.':
    'استشاري باطنة خبرة 11 سنة.',
};


/** How the clinic words a dose and a course. Whole strings, so the pattern matches the longest first. */
const DOSAGE: Table = {
  '10 mg once daily': '10 مجم مرة واحدة يوميًا',
  '5 mg once daily': '5 مجم مرة واحدة يوميًا',
  '500 mg three times daily': '500 مجم ثلاث مرات يوميًا',
  '400 mg every 8 hours after meals': '400 مجم كل 8 ساعات بعد الأكل',
  'Apply twice daily': 'يُدهن مرتين يوميًا',
};

const INSTRUCTIONS: Table = {
  'Thin layer on the affected area': 'طبقة رقيقة على المنطقة المصابة',
};

const DURATION: Table = {
  '5 days': '5 أيام',
  '7 days': '7 أيام',
  '10 days': '10 أيام',
  '14 days': '14 يومًا',
  '30 days': '30 يومًا',
};

const TABLES = [
  DIAGNOSES,
  NOTES,
  REASONS,
  SPECIALTIES,
  CONDITIONS,
  ALLERGIES,
  ORGANISATIONS,
  RELATIONS,
  DRUG_FORMS,
  PLACES,
  PEOPLE,
  UNITS,
  BIOS,
  DOSAGE,
  DURATION,
  INSTRUCTIONS,
];

/** Longest first, so a full address wins over the district inside it. */
const KEYS = [...new Set(TABLES.flatMap((table) => Object.keys(table)))].sort((a, b) => b.length - a.length);

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const LOOKUP: Table = Object.assign({}, ...TABLES);
const PATTERN = new RegExp(KEYS.map(escapeRegExp).join('|'), 'g');

/** Rewrites known clinic vocabulary into the reader's language. Unknown text is untouched. */
export function localizeText(value: string | null | undefined, locale: Locale): string {
  if (!value || locale !== 'ar') return value ?? '';
  return value.replace(PATTERN, (match) => LOOKUP[match] ?? match);
}

export function useClinical() {
  const { locale } = useI18n();
  return {
    tr: (value: string | null | undefined) => localizeText(value, locale),
    /** "Dr. Sara Hassan" in English, "د. سارة حسن" in Arabic. */
    doctor: (name: string | null | undefined) =>
      `${locale === 'ar' ? 'د.' : 'Dr.'} ${localizeText(name ?? '', locale)}`,
    trAll: (values: string[] | null | undefined) => (values ?? []).map((value) => localizeText(value, locale)),
    locale,
  };
}

const LONG_KEYS = KEYS.filter((key) => key.length >= 5).sort((a, b) => b.length - a.length);
const LONG_PATTERN = new RegExp(
  LONG_KEYS.map((key) => `(?<![\\w-])${escapeRegExp(key)}(?![\\w-])`).join('|'),
  'g',
);

/**
 * The same vocabulary pass for the server-rendered record. Only long phrases are
 * rewritten and only outside <style>, so CSS values and short units are never touched;
 * units are handled separately where they follow a number.
 */
export function localizeHtml(html: string, locale: Locale): string {
  if (locale !== 'ar') return html;
  const parts = html.split(/(<style[\s\S]*?<\/style>)/g);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part; // the <style> block
      return part
        .replace(LONG_PATTERN, (match) => LOOKUP[match] ?? match)
        .replace(/(\d)\s?mmHg\b/g, '$1 ملم زئبق')
        .replace(/(\d)\s?bpm\b/g, '$1 نبضة/دقيقة')
        .replace(/(\d)\s?°C\b/g, '$1 °م')
        .replace(/(\d)\s?kg\b/g, '$1 كجم')
        .replace(/(\d)\s?cm\b/g, '$1 سم')
        .replace(/(\d)\s?mg\/dL\b/g, '$1 مجم/دل')
        .replace(/\/min\b/g, '/دقيقة');
    })
    .join('');
}
