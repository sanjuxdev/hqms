/** Synthetic specialist directory data for the public "all specialists" page. */

export interface SpecialistProfile {
  id: string;
  title: string;
  category: string;
  name: string;
  gender: "Female" | "Male";
  image?: string;
  years: number;
  description: string;
}

export interface TitleGroup {
  category: string;
  titles: string[];
}

export const TITLE_GROUPS: TitleGroup[] = [
  {
    category: "Primary & General Care",
    titles: ["General Physician / Internist", "Hospitalist", "Family Medicine Specialist", "Geriatrician"],
  },
  {
    category: "Emergency, Critical Care & Perioperative",
    titles: ["Emergency Medicine Specialist", "Intensivist (Critical Care Specialist)", "Anesthesiologist", "Pain Management Specialist"],
  },
  {
    category: "Medical Specialists",
    titles: [
      "Cardiologist",
      "Interventional Cardiologist",
      "Electrophysiologist",
      "Neurologist",
      "Gastroenterologist",
      "Hepatologist",
      "Pulmonologist",
      "Sleep Medicine Specialist",
      "Nephrologist",
      "Endocrinologist",
      "Medical Oncologist",
      "Hematologist",
      "Rheumatologist",
      "Infectious Disease Specialist",
      "Dermatologist",
      "Allergist / Immunologist",
    ],
  },
  {
    category: "Surgeons",
    titles: [
      "General Surgeon",
      "Cardiothoracic Surgeon",
      "Vascular Surgeon",
      "Neurosurgeon",
      "Orthopedic Surgeon",
      "Surgical Oncologist",
      "Transplant Surgeon",
      "Urologist",
      "Otolaryngologist (ENT Surgeon)",
      "Ophthalmologist",
      "Plastic & Reconstructive Surgeon",
      "Colorectal Surgeon",
      "Bariatric Surgeon",
      "Oral & Maxillofacial Surgeon",
    ],
  },
  {
    category: "Women's & Children's Health",
    titles: [
      "Obstetrician & Gynecologist (OB/GYN)",
      "Maternal-Fetal Medicine Specialist",
      "Reproductive Endocrinologist",
      "Pediatrician",
      "Neonatologist",
      "Pediatric Subspecialist (Cardiologist, Neurologist, Oncologist, Surgeon)",
    ],
  },
  {
    category: "Diagnostic & Lab Specialists",
    titles: ["Radiologist", "Interventional Radiologist", "Pathologist", "Nuclear Medicine Specialist", "Medical Geneticist"],
  },
  {
    category: "Mental Health, Rehabilitation & Supportive Care",
    titles: ["Psychiatrist", "Physiatrist (Physical Medicine & Rehabilitation Specialist)", "Radiation Oncologist", "Palliative Care Specialist"],
  },
];

const FIRST_NAMES = [
  "Elena", "Marcus", "Priya", "Julian", "Sophia", "David", "Clara", "Arjun",
  "Amara", "Noah", "Lina", "Owen", "Maya", "Theo", "Nadia", "Felix",
  "Iris", "Rohan", "Sofia", "Ethan", "Zara", "Leo",
];

const LAST_NAMES = [
  "Vance", "Thorne", "Nair", "Reyes", "Chen", "Okafor", "Lindqvist", "Mehta",
  "Boateng", "Hart", "Ibrahim", "Novak", "Park", "Silva", "Kowalski", "Rossi",
  "Bennett", "Kaur", "Moreau", "Fischer",
];

const GENDERS = [
  "Female", "Male", "Female", "Male", "Female", "Male", "Female", "Male",
  "Female", "Male", "Female", "Male", "Female", "Male", "Female", "Male",
  "Female", "Male", "Female", "Male", "Female", "Male",
] as const;

const FOCUS = [
  "acute assessment and evidence-based treatment",
  "complex diagnostics and coordinated follow-up",
  "minimally invasive techniques and rapid recovery",
  "long-term outcomes and patient education",
  "preventive care and personalised treatment plans",
];

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function doctorsForTitle(title: string, category: string, titleIndex: number): SpecialistProfile[] {
  const count = titleIndex % 3 === 0 ? 3 : 2;
  return Array.from({ length: count }, (_, index) => {
    const seed = titleIndex * 7 + index * 11;
    const name = `Dr. ${FIRST_NAMES[seed % FIRST_NAMES.length]} ${LAST_NAMES[(seed * 3) % LAST_NAMES.length]}`;
    const years = 8 + (seed % 17);
    const focus = FOCUS[(seed + index) % FOCUS.length];
    const id = `${slug(title)}-${index + 1}`;
    return {
      id,
      title,
      category,
      name,
      gender: GENDERS[seed % FIRST_NAMES.length],
      image: `/images/doctors/${id}.jpg`,
      years,
      description: `${name} is a ${title} within ${category}, focused on ${focus} and supporting each patient through clear, coordinated care.`,
    };
  });
}

export const SPECIALISTS = TITLE_GROUPS.flatMap((group, groupIndex) => {
  const offset = TITLE_GROUPS.slice(0, groupIndex).reduce(
    (sum, item) => sum + item.titles.length,
    0,
  );
  return group.titles.flatMap((title, index) =>
    doctorsForTitle(title, group.category, index + offset),
  );
});
