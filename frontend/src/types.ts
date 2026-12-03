export interface SearchPoint { longitude: number; latitude: number }
export interface SearchFilters { gouvernorat?: string; point?: SearchPoint; rayon_km: number }
export interface Mill {
  id: number; nom: string; adresse: string; gouvernorat: string; telephone: string
  statut: 'active'; longitude: number | null; latitude: number | null
  distance_km: number | null; capacite_totale_kg_h: number; nombre_lignes_actives: number
  tarif_trituration_tnd_kg?: string
}
export interface OliveType {
  id: number; code: string; nom: string; nom_fr: string; nom_ar: string; nom_en: string
  rendement_huile_pct: string
}
export interface HarvestEstimate {
  huilerie_id: number; type_olive_id: number; type_olive_code: string; type_olive_nom: string
  quantite_kg: string; rendement_huile_pct: string; litres_estimes: string
  tarif_tnd_kg: string; paiement_estime_tnd: string; indicatif: boolean
}
export interface HarvestReport {
  id: number; reservation_id: number; huilerie_nom: string; type_olive_nom: string | null
  quantite_estimee_kg: string; quantite_reelle_kg: string
  litres_estimes: string | null; litres_reels: string
  paiement_estime_tnd: string | null; paiement_final_tnd: string
  acidite_pct: string | null; commentaire: string
  conseil_ia?: string
  envoye_le: string; lu_le: string | null
  debut_prevu: string; fin_prevue: string
}
export interface MillPage { count: number; next: string | null; previous: string | null; results: Mill[] }
export interface AvailabilityLine {
  ligne_id: number; nom: string; disponible: boolean; code: string; message: string
  debut_prevu: string; fin_prevue: string | null; duree_minutes: number | null
}
export interface Availability { huilerie_id: number; disponible: boolean; lignes: AvailabilityLine[] }
export interface SlotSelection { quantity: string; start: string }
export interface Recommendation {
  rang: number; huilerie: Mill; ligne_id: number; nom_ligne: string
  capacite_kg_h: number; tampon_minutes: number; debut_prevu: string; fin_prevue: string
  duree_minutes: number; attente_minutes: number; motif_code: string; motif: string
  explication_ia?: string
}
export interface Recommendations {
  recommandations: Recommendation[]; verifie_le: string; classement: string
  resume_ia?: string
  suggestions: { code: string; rayon_km?: number; attente_max_minutes?: number }[]
}
export interface UserProfile {
  id: number; username: string; email: string; first_name: string; last_name: string; phone_number: string
  role: 'agriculteur' | 'proprietaire' | 'agent' | 'admin'; preferred_language: 'fr' | 'ar' | 'en'
  is_active?: boolean
  is_administrator?: boolean
  can_access_admin?: boolean
  must_change_password?: boolean
}
export interface Session { user: UserProfile | null; csrfToken: string }
export interface LoginOTPChallenge {
  otpRequired: true
  challenge: string
  emailHint: string
  expiresIn: number
  delivery: 'console' | 'email'
  message: string
  csrfToken: string
}
export interface ReplanProposal {
  notification_id?: number; huilerie_id?: number; huilerie_nom?: string; ligne_id?: number
  quantite_kg?: string; debut_prevu?: string; fin_prevue?: string; duree_minutes?: number; source?: string
}
export interface Booking {
  id: number; agriculteur_id: number; huilerie_id: number; huilerie_nom: string
  huilerie_longitude?: number | null; huilerie_latitude?: number | null
  ligne_id: number; ligne_nom: string
  quantite_estimee_kg: string
  type_olive_id?: number | null; type_olive_nom?: string | null
  rendement_huile_pct_applique?: string | null; litres_estimes?: string | null
  tarif_tnd_kg_applique?: string | null; paiement_estime_tnd?: string | null
  debut_prevu: string; fin_prevue: string; statut: string; statut_libelle: string
  expire_le: string | null; motif_decision: string
  actions_autorisees?: BookingAction[]
  proposition_replanification?: ReplanProposal | null
  has_rapport?: boolean
}
export interface BookingPage { count: number; next: string | null; previous: string | null; results: Booking[] }
export interface Page<T> { count: number; next: string | null; previous: string | null; results: T[] }
export type BookingAction = 'confirmer' | 'annuler' | 'a-replanifier' | 'replanifier'
  | 'demarrer' | 'terminer' | 'retard' | 'absent' | 'valider-proposition' | 'rapport-recolte'
export interface WaitlistEntry {
  id: number; agriculteur_id: number; huilerie_id: number; huilerie_nom: string; ligne_id: number; ligne_nom: string
  quantite_estimee_kg: string; jour: string; debut_souhaite: string; statut: string; statut_libelle: string
  reservation_id: number | null; motif: string; created_at: string
}
export interface ManagedMill {
  id: number; proprietaire_id: number; nom: string; adresse: string; gouvernorat: string; telephone: string
  statut: 'brouillon' | 'active' | 'suspendue' | 'archivee'; archivee_le: string | null
  longitude: number | null; latitude: number | null; photo_url?: string | null
  tarif_trituration_tnd_kg?: string
  permissions: { gerer: boolean; operer: boolean; signaler_panne: boolean; gerer_membres: boolean }
}
export interface Line { id: number; huilerie_id: number; nom: string; capacite_kg_h: number; tampon_minutes: number; active: boolean }
export interface Opening { id: number; huilerie_id: number; debut: string; fin: string; statut: 'ouverte' | 'fermee'; motif: string; active: boolean }
export interface Incident { id: number; ligne_id: number; debut: string; fin: string; fin_effective: string;
  nature: 'panne' | 'maintenance' | 'autre'; motif: string; annulee: boolean; resolue_le: string | null; resolution: string }
export interface Member { id: number; utilisateur_id: number; utilisateur_nom: string; role_local: 'agent' | 'gestionnaire'; active: boolean; peut_signaler_panne: boolean }
export interface AssignableAgent { id: number; username: string; deja_habilite: boolean }
export interface AgentAccount {
  id: number; username: string; email: string; first_name: string; last_name: string; phone_number?: string; role: string
}
export interface Provenance { reservations_non_verifiees: number; operations_non_verifiees: number; reservations_fictives_exclues: number }
export interface Statistics { reservations: number; par_statut: Record<string, number>; huileries_actives_accessibles: number;
  operations_terminees: number; quantite_traitee_kg: string | number; provenance?: Provenance }
export interface AlternativeProposal { huilerie_id: number; huilerie_nom: string; ligne_id: number; quantite_kg: string;
  debut_prevu: string; fin_prevue: string; duree_minutes: number; verifie_le: string }
export interface InternalNotification { id: number; reservation_id: number; code: string; message: string; motif: string;
  created_at: string; lu_le: string | null; proposition?: Partial<AlternativeProposal> }
export interface Indicators extends Statistics {
  periode: { debut: string; fin: string; fuseau: string }; inclure_fictives: boolean
  durees: { operations_comparees: number; prevues_total_minutes: number; reelles_total_minutes: number;
    prevues_moyenne_minutes: number | null; reelles_moyenne_minutes: number | null }
  occupation: { accessible: boolean; minutes_disponibles: number; minutes_reservees: number; taux_pct: number | null }
  pannes: { accessible: boolean; nombre: number; minutes_indisponibles: number; en_cours: number }
}
export interface BookingHistory { id: number; ancien_statut: string; nouveau_statut: string; motif: string; created_at: string }
export interface Operation { id: number; reservation_id: number; quantite_reelle_kg: string | null; debut_reel: string | null; fin_reelle: string | null;
  observation: string; origine_donnees?: 'fictive' | 'non_verifiee' | 'reelle' }
export interface CalendarSlot { ligne_id: number; nom_ligne: string; debut_prevu: string; fin_prevue: string; duree_minutes: number }
export interface SlotCalendar { huilerie_id: number; creneaux: CalendarSlot[]; debut: string; fin: string; verifie_le: string }
export interface DurationEvaluation {
  version: string
  created_at: string
  source: 'reelle' | 'simulation'
  statut: 'insuffisant' | 'evalue'
  rapport: {
    total_eligible: number; entrainement: number; validation: number; purge: number
    mae_minutes: number | null; mae_reference_minutes: number | null; mae_arrondie_minutes: number | null
    activation_autorisee: boolean
  }
}
export interface PredictionStatus {
  production: { methode: 'formule'; version: string; modele_version: null }
  historique: { eligibles: number; exclusions: Record<string, number> }
  derniere_evaluation_reelle: DurationEvaluation | null
  derniere_simulation: DurationEvaluation | null
}
