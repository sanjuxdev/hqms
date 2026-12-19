/**
 * Semantic mapping for the Indian historical human sketches bundled from
 * doc-images/indian_historical_human_sketches into public/images/sketches/.
 */

export const SKETCHES = {
  tulsiConsultation: "/images/sketches/01_tulsi_offering_consultation.png",
  nadiPariksha: "/images/sketches/02_nadi_pariksha_pulse_exam.png",
  herbalMortarPestle: "/images/sketches/03_herbal_mortar_pestle.png",
  palmLeafScholars: "/images/sketches/04_palm_leaf_manuscript_scholars.png",
  herbalPoultice: "/images/sketches/05_herbal_poultice_bandaging.png",
  botanicalGathering: "/images/sketches/06_botanical_herb_gathering.png",
  seatedReader: "/images/sketches/07_seated_manuscript_reader.png",
  vaidyaKalasha: "/images/sketches/08_standing_vaidya_kalasha.png",
  womanPouringElixir: "/images/sketches/09_woman_pouring_elixir.png",
  motherChildCare: "/images/sketches/10_mother_and_child_care.png",
  womanProfileBust: "/images/sketches/11_classical_woman_profile_bust.png",
  recliningRecovery: "/images/sketches/12_reclining_rest_and_recovery.png",
  yogaMeditation: "/images/sketches/13_yoga_dhyana_meditation.png",
  elderCare: "/images/sketches/14_elder_care_consultation.png",
  apothecaryVessels: "/images/sketches/15_ayurvedic_apothecary_vessels.png",
  womanWithLotus: "/images/sketches/16_standing_woman_with_lotus.png",
  vaidyaProfileBust: "/images/sketches/17_classical_vaidya_profile_bust.png",
  footOilTherapy: "/images/sketches/18_padabhyanga_foot_oil_therapy.png",
  herbalDecoction: "/images/sketches/19_herbal_decoction_preparation.png",
  familyWellness: "/images/sketches/20_family_wellness_scene.png",
} as const;

export const SKETCH_BY_PATH: Array<{ prefix: string; src: string }> = [
  { prefix: "/admin/generate-token", src: SKETCHES.apothecaryVessels },
  { prefix: "/admin/dashboard", src: SKETCHES.elderCare },
  { prefix: "/dashboard", src: SKETCHES.elderCare },
  { prefix: "/admin/queue", src: SKETCHES.herbalPoultice },
  { prefix: "/queue", src: SKETCHES.herbalPoultice },
  { prefix: "/console", src: SKETCHES.nadiPariksha },
  { prefix: "/admin/doctors", src: SKETCHES.vaidyaKalasha },
  { prefix: "/doctors", src: SKETCHES.vaidyaKalasha },
  { prefix: "/admin/departments", src: SKETCHES.herbalMortarPestle },
  { prefix: "/departments", src: SKETCHES.herbalMortarPestle },
  { prefix: "/live", src: SKETCHES.herbalDecoction },
  { prefix: "/simulation", src: SKETCHES.womanPouringElixir },
  { prefix: "/analytics", src: SKETCHES.palmLeafScholars },
  { prefix: "/audit", src: SKETCHES.seatedReader },
  { prefix: "/users", src: SKETCHES.motherChildCare },
  { prefix: "/settings", src: SKETCHES.yogaMeditation },
];

export function sketchForPath(pathname: string): string {
  const match = SKETCH_BY_PATH.find((item) => pathname.startsWith(item.prefix));
  return match?.src ?? SKETCHES.tulsiConsultation;
}

export const SKETCH_GALLERY = [
  { src: SKETCHES.tulsiConsultation, label: "Tulsi Consultation" },
  { src: SKETCHES.nadiPariksha, label: "Nadi Pariksha" },
  { src: SKETCHES.herbalMortarPestle, label: "Herbal Mortar & Pestle" },
  { src: SKETCHES.palmLeafScholars, label: "Palm-Leaf Scholars" },
  { src: SKETCHES.herbalPoultice, label: "Herbal Poultice Care" },
  { src: SKETCHES.botanicalGathering, label: "Botanical Gathering" },
  { src: SKETCHES.seatedReader, label: "Manuscript Study" },
  { src: SKETCHES.vaidyaKalasha, label: "Standing Vaidya" },
  { src: SKETCHES.womanPouringElixir, label: "Elixir Preparation" },
  { src: SKETCHES.motherChildCare, label: "Mother & Child Care" },
  { src: SKETCHES.womanProfileBust, label: "Classical Portrait" },
  { src: SKETCHES.recliningRecovery, label: "Rest & Recovery" },
  { src: SKETCHES.yogaMeditation, label: "Dhyana Meditation" },
  { src: SKETCHES.elderCare, label: "Elder Care" },
  { src: SKETCHES.apothecaryVessels, label: "Apothecary Vessels" },
  { src: SKETCHES.womanWithLotus, label: "Lotus Offering" },
  { src: SKETCHES.vaidyaProfileBust, label: "Vaidya Portrait" },
  { src: SKETCHES.footOilTherapy, label: "Padabhyanga Therapy" },
  { src: SKETCHES.herbalDecoction, label: "Herbal Decoction" },
  { src: SKETCHES.familyWellness, label: "Family Wellness" },
] as const;
