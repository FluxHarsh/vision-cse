export type EventsAuthRole = 'superadmin' | 'admin' | 'moderator' | 'user'
export type StaffRealm = 'admin' | 'moderator'
export type EventStatus = 'upcoming' | 'open' | 'closing_soon' | 'closed' | 'archived'
export type RegMode = 'individual' | 'team'
export type ParticipantType = 'manit' | 'outside'
export type FieldType = 'text' | 'email' | 'number' | 'url' | 'select' | 'checkbox' | 'textarea'

export interface EventIdentity {
  id: string
  full_name: string
  email: string
  role: EventsAuthRole
  is_active: boolean
  must_change_password: boolean
  created_at: string
}

export interface AuthMessageResponse {
  message: string
  user: EventIdentity | null
}

export interface SessionRecord {
  id: string
  subject_id: string
  realm: EventsAuthRole
  ip_address: string | null
  user_agent: string | null
  created_at: string
  expires_at: string
  revoked_at: string | null
}

export type FieldAudience = 'all' | 'manit' | 'outside'

export interface CustomField {
  audience?: FieldAudience
  key: string
  label: string
  type: FieldType
  required: boolean
  options: string[]
}

export interface RegistrationTier {
  key: string
  label: string
  team_size: number
  fee_inr: number
  upi_id?: string
  qr_url: string | null
}

export interface StaffMemberRecord {
  id: string
  full_name: string
  email: string
  role: 'superadmin' | 'admin' | 'moderator'
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface EventRecord {
  id: string
  title: string
  summary: string
  description: string
  banner_url: string | null
  venue: string
  event_date: string
  event_time: string
  reg_open_at: string
  reg_close_at: string
  max_capacity: number
  manit_capacity?: number
  outside_capacity?: number
  is_paid: boolean
  fee_inr: number
  team_registration_enabled: boolean
  team_fee_inr: number
  free_for_manit: boolean
  manit_is_paid?: boolean
  manit_fee_inr?: number
  manit_upi_id?: string
  manit_upi_qr_url?: string | null
  manit_register_path: string
  registration_mode: RegMode
  max_team_size: number
  registration_tiers?: RegistrationTier[]
  upi_id: string
  upi_qr_url: string | null
  coordinators: string[]
  custom_fields: CustomField[]
  status: EventStatus
  is_active: boolean
  is_published: boolean
  is_archived: boolean
  registrations_enabled: boolean
  allow_cancellation: boolean
  allow_payment_resubmit: boolean
  feedback_enabled?: boolean
  is_completed?: boolean
  is_started?: boolean
  is_reg_open?: boolean
  reg_status_message?: string
  created_at: string
  updated_at: string
}

export interface PublicEventCard {
  id: string
  title: string
  summary: string
  banner_url: string | null
  venue: string
  event_date: string
  event_time: string
  is_paid: boolean
  fee_inr: number
  team_registration_enabled: boolean
  team_fee_inr: number
  free_for_manit: boolean
  manit_is_paid?: boolean
  manit_fee_inr?: number
  manit_upi_id?: string
  manit_upi_qr_url?: string | null
  manit_register_path: string
  registration_mode: RegMode
  max_team_size: number
  registration_tiers?: RegistrationTier[]
  status: EventStatus
  is_active: boolean
  is_archived: boolean
  reg_open_at?: string
  reg_close_at?: string
  feedback_enabled?: boolean
  is_completed?: boolean
  is_started?: boolean
  is_reg_open?: boolean
  reg_status_message?: string
}

export interface PublicEventsResponse {
  upcoming: PublicEventCard[]
  past: PublicEventCard[]
}

export interface StaffSummary {
  id: string
  full_name: string
  email: string
  role: EventsAuthRole
  is_active: boolean
}

export interface TeamTask {
  id: string
  team_id: string
  title: string
  instructions: string
  assigned_by: string | null
  created_at: string
}

export interface TeamRecord {
  id: string
  event_id: string
  event_title: string
  name: string
  work_description: string
  leader: StaffSummary
  members: StaffSummary[]
  tasks: TeamTask[]
  created_at: string
}

export type DiscountType = 'percentage' | 'fixed'

export interface CouponRecord {
  id: string
  event_id: string
  event_title: string
  code: string
  discount_type: DiscountType
  discount_value: number
  max_discount_inr: number
  usage_limit: number
  used_count: number
  valid_from: string
  valid_until: string
  rule_note: string
  tier_key?: string | null
  tier_label?: string
  qr_url?: string | null
  tier_qr_urls?: Record<string, string>
  is_active: boolean
  created_at: string
}

export interface RegistrationRecord {
  id: string
  registration_code: string
  event_id: string
  event_title: string
  user_id: string | null
  full_name: string
  email: string
  phone: string
  participant_type: ParticipantType
  scholar_number: string | null
  is_manit_verified: boolean
  email_verified_at: string | null
  registration_mode: RegMode
  tier_key?: string | null
  team_size?: number
  team_name: string | null
  team_members: Array<{ name?: string; email?: string; phone?: string }>
  custom_answers: Record<string, string | boolean>
  coupon_code: string | null
  base_amount_inr: number
  discount_amount_inr: number
  final_amount_inr: number
  status: string
  qr_token: string
  latest_payment_status: string | null
  latest_rejection_reason: string
  confirmed_at: string | null
  cancelled_at: string | null
  created_at: string
}

export interface PaymentRecord {
  id: string
  registration_id: string
  registration_code: string
  event_id: string
  event_title: string
  participant_name: string
  participant_email: string
  amount_inr: number
  screenshot_url: string
  original_filename: string
  attempt_number: number
  status: 'submitted' | 'approved' | 'rejected'
  rejection_reason: string
  verified_by_name: string | null
  verified_at: string | null
  created_at: string
}

export interface PaymentSummaryResponse {
  pending_count: number
  approved_count: number
  rejected_count: number
  verified_collections_inr: number
  payments: PaymentRecord[]
}

export interface EventDayInfo {
  day_number: number
  date: string
  label: string
}

export interface AttendanceEntry {
  registration_id: string
  registration_code: string
  event_id: string
  event_title: string
  full_name: string
  email: string
  phone: string
  participant_type?: ParticipantType
  scholar_number?: string | null
  qr_token: string
  is_present: boolean
  attendance_date?: string | null
  method: 'qr' | 'manual' | null
  marked_by_name: string | null
  marked_at: string | null
  days_attended?: string[]
  days_present_count?: number
  total_event_days?: number
  attended_all_days?: boolean
}

export interface AttendanceActionResponse {
  message: string
  entry: AttendanceEntry
}

export interface AttendanceSummaryResponse {
  event_id?: string | null
  event_title?: string
  event_days?: EventDayInfo[]
  selected_date?: string
  today_date?: string
  gate_open?: boolean
  gate_state?: 'open' | 'not_started' | 'ended' | 'no_date' | string
  gate_message?: string
  total_confirmed: number
  present_count: number
  absent_count: number
  attendance_rate_pct: number
  manit_count?: number
  outside_count?: number
  all_days_present_count?: number
  records: AttendanceEntry[]
}

export type CertFontStyle = 'sans' | 'serif' | 'bold'
export type CertAlign = 'center' | 'left'

export interface NameLayout {
  x_pct: number
  y_pct: number
  font_size_pct: number
  font_color: string
  font_style: CertFontStyle
  align: CertAlign
  max_width_pct: number
}

export interface CertificateTemplate {
  id: string
  event_id: string
  original_filename: string
  preview_url: string
  image_width: number
  image_height: number
  layout: NameLayout
  updated_at: string
}

export interface CertificateRecord {
  id: string
  event_id: string
  event_title: string
  registration_id: string
  participant_name: string
  participant_email: string
  download_url: string
  issued_at: string
}

export interface AdminCertificateOverview {
  event_id: string
  template: CertificateTemplate | null
  eligible_count: number
  eligible_any_day_count?: number
  eligible_all_days_count?: number
  total_event_days?: number
  certificates: CertificateRecord[]
}

export interface ResourceRecord {
  id: string
  event_id: string
  event_title: string
  title: string
  description: string
  category: string
  resource_kind: 'file' | 'link'
  original_filename: string | null
  file_size_bytes: number
  external_url: string | null
  download_url: string | null
  confirmed_only: boolean
  available_from: string
  available_until: string
  is_available_now: boolean
  accessible: boolean
  created_by_name: string
  created_at: string
}

export interface FeedbackItem {
  id: string
  event_id: string
  event_title: string
  is_anonymous: boolean
  participant_name: string | null
  overall_rating: number
  speaker_rating: number
  content_rating: number
  organization_rating: number
  comments: string
  submitted_at: string
}

export interface FeedbackAnalytics {
  total_responses: number
  avg_overall: number
  avg_speaker: number
  avg_content: number
  avg_organization: number
  overall_distribution: Record<string, number>
  responses: FeedbackItem[]
}

export interface GalleryItemRecord {
  id: string
  event_id: string
  event_title: string
  album: string
  media_type: 'photo' | 'video_upload' | 'video_link'
  media_url: string | null
  external_url: string | null
  caption: string
  is_published: boolean
  created_at: string
}

export type AnnouncementAudience = 'all' | 'confirmed' | 'pending' | 'attended'

export interface MailerStatus {
  provider: string
  resend_configured: boolean
  mail_from: string
  mail_noreply_from: string
  mail_reply_to: string | null
  test_override_active: boolean
  test_override_to: string | null
  sent_today_utc: number
  daily_soft_limit: number
  remaining_today: number
}

export interface EmailLogRecord {
  id: string
  event_id: string | null
  recipient_email: string
  email_type: string
  subject: string
  delivery_mode: string
  error_message: string
  created_at: string
}

export interface BroadcastResult {
  message: string
  total_targets: number
  sent_count: number
  failed_count: number
  skipped_over_limit: number
  remaining_today: number
}

export interface AnnouncementRecord {
  id: string
  event_id: string
  event_title: string
  title: string
  body: string
  audience: AnnouncementAudience
  is_published: boolean
  emailed_count: number
  created_by_name: string
  created_at: string
}

export interface ManitVerificationRequestResponse {
  message: string
  email: string
  scholar_number: string
  expires_in_seconds: number
  resend_after_seconds: number
  delivery_mode: string
}

export interface ManitVerificationConfirmedResponse {
  message: string
  verification_token: string
  email: string
  scholar_number: string
  expires_in_seconds: number
  manit_is_paid?: boolean
  manit_fee_inr?: number
  manit_upi_id?: string
  manit_upi_qr_url?: string | null
}

export interface ManitRegisterResponse {
  message: string
  registration_code: string
  status: string
  final_amount_inr: number
  participant_type: ParticipantType
  scholar_number: string
  email: string
  qr_token: string
}

export interface CouponValidateResponse {
  valid: boolean
  code: string | null
  tier_key?: string | null
  base_amount_inr: number
  discount_amount_inr: number
  final_amount_inr: number
  qr_url?: string | null
  message: string
}

export interface PublicRegisterResponse {
  message: string
  registration_code: string
  status: string
  final_amount_inr: number
}
