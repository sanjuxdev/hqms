/** Public service catalogue shown in full on the welcome page. */

export interface ServiceItem {
  title: string;
  image: string;
  copy: string;
}

export const SERVICES: ServiceItem[] = [
  {
    title: "Cardiology",
    image: "/images/services/cardiology.png",
    copy: "Heart and cardiovascular assessment, diagnostics and ongoing care.",
  },
  {
    title: "Ophthalmology",
    image: "/images/services/ophthalmology.png",
    copy: "Vision testing, eye conditions and urgent ocular assessment.",
  },
  {
    title: "Orthopedics",
    image: "/images/services/orthopedics.png",
    copy: "Bones, joints, fractures and musculoskeletal recovery.",
  },
  {
    title: "General Medicine",
    image: "/images/services/general_medicine.png",
    copy: "Everyday illness, preventive checks and internal medicine.",
  },
  {
    title: "Pulmonology",
    image: "/images/services/pulmonology.png",
    copy: "Breathing, lung function and respiratory conditions.",
  },
  {
    title: "Emergency Medicine",
    image: "/images/services/emergency_medicine.png",
    copy: "Urgent triage, stabilisation and emergency treatment.",
  },
  {
    title: "Dressing & Procedures",
    image: "/images/services/dressing_and_procedures.png",
    copy: "Wound care, dressings and minor outpatient procedures.",
  },
  {
    title: "Vaccination & Preventive",
    image: "/images/services/vaccination_and_preventive.png",
    copy: "Immunisations, screening and preventive health visits.",
  },
  {
    title: "Dentistry",
    image: "/images/services/dentistry.png",
    copy: "Oral health, dental pain and emergency dental care.",
  },
];
