/**
 * Portrait photos for the demo people.
 *
 * The seeded doctors and patients are demo accounts, so their portraits are licensed
 * stock (Pexels, see public/images/CREDITS.md) used as demo data. A person keeps the same
 * photo everywhere because the file is chosen by name, with a stable id-based choice as
 * the fallback for anyone not in the table. If a photo is missing or fails to load the
 * component falls back to an initials avatar.
 */

export type Person = { id?: string; name: string; gender?: 'male' | 'female' | null };

const BY_NAME: Record<string, string> = {
  // Doctors
  'sara hassan': 'sara-hassan',
  'laila ibrahim': 'laila-ibrahim',
  'youssef mahmoud': 'youssef-mahmoud',
  'karim adel': 'karim-adel',
  // Patients
  'omar samir': 'omar-samir',
  'mona nabil': 'mona-nabil',
  'ahmed kamal': 'ahmed-kamal',
  'sara saad': 'sara-saad',
  'youssef farouk': 'youssef-farouk',
  'laila hassan': 'laila-hassan',
  'karim mahmoud': 'karim-mahmoud',
  'nour ibrahim': 'nour-ibrahim',
  'hassan adel': 'hassan-adel',
  'salma fathy': 'salma-fathy',
  'mostafa samir': 'mostafa-samir',
  'hana nabil': 'hana-nabil',
};

const FEMALE = ['sara-saad', 'mona-nabil', 'laila-hassan', 'nour-ibrahim', 'salma-fathy', 'hana-nabil', 'laila-ibrahim', 'sara-hassan'];
const MALE = ['omar-samir', 'ahmed-kamal', 'youssef-farouk', 'karim-mahmoud', 'hassan-adel', 'mostafa-samir', 'karim-adel', 'youssef-mahmoud'];

function hash(value: string) {
  let out = 0;
  for (let index = 0; index < value.length; index += 1) {
    out = (out * 31 + value.charCodeAt(index)) % 100000;
  }
  return out;
}

/** The photo path for a person, or null when there is none (then initials are shown). */
export function portraitFor(person: Person): string | null {
  const name = person.name.replace(/^(Dr|Prof)\.?\s+/i, '').trim().toLowerCase();
  const known = BY_NAME[name];
  if (known) return `/images/people/${known}.jpg`;
  if (!person.gender) return null;
  const pool = person.gender === 'female' ? FEMALE : MALE;
  const pick = pool[hash(person.id ?? name) % pool.length];
  return `/images/people/${pick}.jpg`;
}
